// Aplica as migrations num Postgres em memória (PGlite) com stub do Supabase
// (schema auth, papéis anon/authenticated) e testa RLS e regras do fluxo editorial.
// Uso: pnpm --filter @euaggelion/db test:db
import { PGlite } from "@electric-sql/pglite"
import fs from "node:fs"
import path from "node:path"

const dir = process.argv[2] ?? new URL("../../../supabase/migrations", import.meta.url).pathname
const db = new PGlite()
let pass = 0,
  fail = 0
const ok = (name) => {
  pass++
  console.log("  ✓", name)
}
const bad = (name, e) => {
  fail++
  console.log("  ✗", name, "→", e)
}

// --- Stub do ambiente Supabase -------------------------------------------------
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`)

for (const f of fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort()) {
  try {
    await db.exec(fs.readFileSync(path.join(dir, f), "utf8"))
    console.log("migrated", f)
  } catch (e) {
    console.log("FAILED", f, e.message)
    process.exit(1)
  }
}

// --- Helpers -------------------------------------------------------------------
const U = {
  admin: "00000000-0000-0000-0000-00000000000a",
  tr: "00000000-0000-0000-0000-00000000000b",
  rev: "00000000-0000-0000-0000-00000000000c",
  reader: "00000000-0000-0000-0000-00000000000d",
}
async function as(who, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`)
  if (who === "anon") await db.exec(`set role anon;`)
  else if (who !== "service")
    await db.exec(`select set_config('request.jwt.claim.sub', '${U[who]}', false); set role authenticated;`)
  try {
    if (!params && sql.trim().replace(/;$/, "").includes(";")) {
      const rs = await db.exec(sql)
      return rs[rs.length - 1]
    }
    return await db.query(sql, params)
  } finally {
    await db.exec("reset role;")
  }
}
async function expectOk(name, who, sql, params) {
  try {
    const r = await as(who, sql, params)
    ok(name)
    return r
  } catch (e) {
    bad(name, e.message)
  }
}
async function expectErr(name, who, sql, match, params) {
  try {
    await as(who, sql, params)
    bad(name, "esperava erro")
  } catch (e) {
    !match || e.message.includes(match) ? ok(`${name} (${e.message.slice(0, 70)})`) : bad(name, e.message)
  }
}

// --- Usuários (trigger handle_new_user) ----------------------------------------
console.log("\nContas e acesso por app")
await db.query(
  `insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ($1, 'admin@x.org', '{"name":"Admin"}', '{"apps":{"luther":"admin"}}'),
  ($2, 'tr@x.org', '{"name":"Tradutor"}', '{"apps":{"luther":"translator"}}'),
  ($3, 'rev@x.org', '{}', '{"apps":{"luther":"reviewer","atlas":"viewer"}}'),
  ($4, 'leitor@x.org', '{"name":"Leitor"}', '{}')`,
  [U.admin, U.tr, U.rev, U.reader],
)
const profiles = (await db.query(`select email, name from public.profiles order by email`)).rows
profiles.length === 4 && profiles.find((r) => r.email === "rev@x.org").name === "rev"
  ? ok("perfil global criado para todo usuário")
  : bad("perfis", JSON.stringify(profiles))
const mem = (
  await db.query(
    `select p.email, m.app, m.role from public.app_memberships m join public.profiles p on p.id = m.user_id order by 1, 2`,
  )
).rows
mem.length === 4 && mem.some((m) => m.email === "rev@x.org" && m.app === "atlas") && !mem.some((m) => m.email === "leitor@x.org")
  ? ok("memberships por app vindas do convite (leitor sem acesso ao Luther)")
  : bad("memberships", JSON.stringify(mem))
await expectErr(
  "papel inválido no Luther é recusado",
  "service",
  `insert into public.app_memberships (user_id, app, role) values ('${U.reader}', 'luther', 'owner')`,
  "app_memberships_luther_role",
)
await expectErr("client não lê memberships (nem as próprias)", "tr", `select * from public.app_memberships`, "permission denied")
await expectErr(
  "client não se concede acesso",
  "reader",
  `insert into public.app_memberships (user_id, app, role) values ('${U.reader}', 'luther', 'admin')`,
  "permission denied",
)
await expectErr("helpers de papel ficam fora da API (schema private)", "tr", `select public.is_luther_member()`, "does not exist")
await expectOk("tradutor edita o próprio nome", "tr", `update public.profiles set name='Davi' where id='${U.tr}'`)
const readerProfiles = await as("reader", `select count(*)::int as n from public.profiles`)
readerProfiles.rows[0].n === 1
  ? ok("usuário fora do Luther só vê o próprio perfil")
  : bad("perfis do leitor", readerProfiles.rows[0].n)
await expectErr("anon não lê perfis", "anon", `select * from public.profiles`, "permission denied")

// --- Conteúdo ------------------------------------------------------------------
console.log("\nConteúdo")
await expectErr("tradutor não cria autor", "tr", `insert into public.authors (name, slug) values ('X','x')`, "row-level security")
const author = (
  await expectOk(
    "admin cria autor",
    "admin",
    `insert into public.authors (name, slug) values ('C. H. Spurgeon','c-h-spurgeon') returning id`,
  )
).rows[0].id
await expectErr(
  "data incoerente com a precisão",
  "admin",
  `insert into public.works (author_id, type, slug, title, date_text, date_precision) values ('${author}','sermon','x','X','1855-01','year')`,
  "works_date_matches_precision",
)
const work = (
  await expectOk(
    "admin cria obra",
    "admin",
    `insert into public.works (author_id, type, slug, title, date_text, date_precision, status) values ('${author}','sermon','the-immutability-of-god','The Immutability of God','1855-01-07','day','active') returning id`,
  )
).rows[0].id
const readerWorks = await as("reader", `select count(*)::int as n from public.works`)
readerWorks.rows[0].n === 0
  ? ok("usuário sem acesso ao Luther não vê obras em andamento")
  : bad("obras do leitor", readerWorks.rows[0].n)
await expectErr(
  "usuário sem acesso ao Luther não cria versão",
  "reader",
  `select public.create_translation_version('${work}', 'pt-BR')`,
  "revisores",
)
const segs = JSON.stringify([
  { position: 0, kind: "title", text: "The Immutability of God", ast_path: "0" },
  { position: 1, kind: "paragraph", text: "It has been said by some one...", ast_path: "1" },
  { position: 2, kind: "quote", text: "Great God, how infinite art thou", ast_path: "2" },
])
await expectErr(
  "tradutor não cria versão do original",
  "tr",
  `select public.create_source_version('${work}', '# x', '${segs}'::jsonb)`,
  "administradores",
)
const sv1 = (
  await expectOk(
    "admin cria versão 1 do original",
    "admin",
    `select public.create_source_version('${work}', '# mdx', '${segs}'::jsonb) as id`,
  )
).rows[0].id
await expectErr(
  "versão do original é imutável",
  "service",
  `update public.source_versions set mdx='y' where id='${sv1}'`,
  "imutável",
)

// --- Traduções -----------------------------------------------------------------
console.log("\nTraduções")
await expectErr(
  "idioma en recusado",
  "admin",
  `select public.create_translation_version('${work}', 'en-US')`,
  "translations_language_check",
)
await expectErr(
  "tradutor não cria versão de tradução",
  "tr",
  `select public.create_translation_version('${work}', 'pt-BR')`,
  "revisores",
)
const v1 = (await expectOk("revisor cria v1 pt-BR", "rev", `select public.create_translation_version('${work}', 'pt-BR') as id`))
  .rows[0].id
await expectErr(
  "só uma versão em andamento",
  "admin",
  `select public.create_translation_version('${work}', 'pt-BR')`,
  "em andamento",
)
const S = Object.fromEntries(
  (
    await db.query(
      `select s.id, ss.position from public.segments s join public.source_segments ss on ss.id = s.source_segment_id where s.translation_version_id = $1`,
      [v1],
    )
  ).rows.map((r) => [r.position, r.id]),
)

console.log("\nFluxo editorial")
await expectErr(
  "original → approved é inválido",
  "admin",
  `update public.segments set stage='approved' where id='${S[1]}'`,
  "inválida",
)
const r1 = await expectOk(
  "tradutor escreve texto (vai para translation)",
  "tr",
  `update public.segments set text='Já se disse que...' where id='${S[1]}' returning stage`,
)
r1?.rows[0].stage === "translation" ? ok("etapa automática original → translation") : bad("etapa automática", r1?.rows[0]?.stage)
await expectOk(
  "IA traduz o título",
  "tr",
  `select stage from public.apply_ai_translation('${S[0]}', 'A Imutabilidade de Deus', 'deepseek-chat', 42)`,
)
const rev = (await db.query(`select origin, model, tokens from public.segment_revisions where segment_id=$1`, [S[0]])).rows[0]
rev?.origin === "ai" && rev.model === "deepseek-chat" && rev.tokens === 42
  ? ok("revisão registra origem IA, modelo e tokens")
  : bad("revisão IA", JSON.stringify(rev))
const hrev = (await db.query(`select origin, author_id from public.segment_revisions where segment_id=$1`, [S[1]])).rows[0]
hrev?.origin === "human" && hrev.author_id === U.tr ? ok("revisão humana com autor") : bad("revisão humana", JSON.stringify(hrev))
await expectOk("tradutor envia para revisão", "tr", `update public.segments set stage='review' where id in ('${S[0]}','${S[1]}')`)
await expectErr(
  "tradutor não aprova",
  "tr",
  `update public.segments set stage='approved' where id='${S[1]}'`,
  "papel não permite",
)

// Threads
const t1 = (
  await expectOk(
    "tradutor abre thread na tradução",
    "tr",
    `insert into public.comment_threads (translation_version_id, segment_id, side, quote, start_offset, end_offset, created_by) values ('${v1}','${S[1]}','target','disse',3,8,'${U.tr}') returning id`,
  )
).rows[0].id
await expectOk(
  "revisor abre thread no original",
  "rev",
  `insert into public.comment_threads (translation_version_id, segment_id, side, quote, start_offset, end_offset, created_by) values ('${v1}','${S[0]}','source','Immutability',4,16,'${U.rev}') returning id`,
)
await expectErr(
  "thread com segmento de outra versão é recusada (FK composta)",
  "tr",
  `insert into public.comment_threads (translation_version_id, segment_id, side, quote, start_offset, end_offset, created_by) values (gen_random_uuid(),'${S[1]}','target','x',0,1,'${U.tr}')`,
)
await expectErr(
  "thread aberta na tradução bloqueia aprovação",
  "rev",
  `update public.segments set stage='approved' where id='${S[1]}'`,
  "threads abertas",
)
await expectOk(
  "thread no original não bloqueia aprovação",
  "rev",
  `update public.segments set stage='approved' where id='${S[0]}'`,
)
await expectErr(
  "segmento aprovado não aceita edição direta",
  "rev",
  `update public.segments set text='outro' where id='${S[0]}'`,
  "mova-o para revisão",
)
const se = (
  await db.query(
    `select from_stage, to_stage, actor_id from public.stage_events where segment_id=$1 order by created_at desc limit 1`,
    [S[0]],
  )
).rows[0]
se?.to_stage === "approved" && se.actor_id === U.rev
  ? ok("stage_events registra a transição e o autor")
  : bad("stage_events", JSON.stringify(se))

// Comentários e notificações
await expectOk(
  "revisor responde mencionando o admin",
  "rev",
  `insert into public.comments (thread_id, author_id, body, mentions) values ('${t1}','${U.rev}','Sugiro "afirmou"', array['${U.admin}']::uuid[])`,
)
const notes = (await db.query(`select user_id, kind from public.notifications order by kind`)).rows
notes.some((n) => n.user_id === U.admin && n.kind === "mention") &&
notes.some((n) => n.user_id === U.tr && n.kind === "reply") &&
!notes.some((n) => n.user_id === U.rev)
  ? ok("notificações: menção ao admin, resposta ao autor da thread")
  : bad("notificações", JSON.stringify(notes))
const myNotes = await as("tr", `select count(*)::int as n from public.notifications`)
myNotes.rows[0].n === 1 ? ok("usuário só vê as próprias notificações") : bad("RLS notificações", myNotes.rows[0].n)
await expectErr(
  "tradutor não resolve thread de outro",
  "tr",
  `update public.comment_threads set status='resolved' where id=(select id from public.comment_threads where side='source')`,
  "Apenas quem abriu",
)
await expectOk("autor resolve a própria thread", "tr", `update public.comment_threads set status='resolved' where id='${t1}'`)
const resolvedNote = (
  await db.query(`select count(*)::int as n from public.notifications where kind='thread_resolved' and user_id=$1`, [U.rev])
).rows[0].n
resolvedNote === 1 ? ok("notificação de thread resolvida ao participante") : bad("thread_resolved", resolvedNote)
await expectErr(
  "não comenta em thread resolvida",
  "rev",
  `insert into public.comments (thread_id, author_id, body) values ('${t1}','${U.rev}','x')`,
  "reabra",
)

// Publicação
console.log("\nPublicação")
await expectErr(
  "não publica com segmentos pendentes",
  "rev",
  `select public.publish_translation_version('${v1}', '# A Imutabilidade')`,
  "não aprovado",
)
await expectOk("revisor aprova o restante", "rev", `update public.segments set stage='approved' where id='${S[1]}'`)
await expectOk(
  "IA + aprovação do 3º segmento",
  "rev",
  `select public.apply_ai_translation('${S[2]}', 'Grande Deus, quão infinito és tu', 'deepseek-chat'); update public.segments set stage='review' where id='${S[2]}'; update public.segments set stage='approved' where id='${S[2]}';`,
)
const ov = (
  await as(
    "rev",
    `select segments_total, segments_approved, open_target_threads, open_source_threads, can_publish, is_outdated from public.translation_version_overview where id='${v1}'`,
  )
).rows[0]
ov.can_publish && ov.open_source_threads === 1 && !ov.is_outdated
  ? ok("overview: pronta para publicar, thread do original não conta")
  : bad("overview", JSON.stringify(ov))
await expectErr(
  "status não muda por update direto",
  "admin",
  `update public.translation_versions set status='published' where id='${v1}'`,
  "publish_translation_version",
)
await expectErr(
  "tradutor não publica",
  "tr",
  `select public.publish_translation_version('${v1}', '# A Imutabilidade')`,
  "revisores publicam",
)
await expectOk(
  "revisor publica v1",
  "rev",
  `select public.publish_translation_version('${v1}', '---\ntitle: A Imutabilidade de Deus\n---\n# A Imutabilidade de Deus')`,
)
const snap = (await db.query(`select contributors from public.translation_versions where id=$1`, [v1])).rows[0].contributors
JSON.stringify(snap) ===
JSON.stringify([
  { name: "Davi", roles: ["translator"] },
  { name: "rev", roles: ["translator", "reviewer"] },
])
  ? ok("publicação congela os colaboradores (tradução por IA/edição e revisão, pelo que cada um fez)")
  : bad("contributors v1", JSON.stringify(snap))
await expectErr(
  "colaboradores não mudam por update direto",
  "admin",
  `update public.translation_versions set contributors='[]' where id='${v1}'`,
  "publish_translation_version",
)
await expectErr(
  "usuário fora do Luther não consulta colaboradores",
  "reader",
  `select * from public.version_contributors('${v1}')`,
  "restrito",
)
await expectErr(
  "versão publicada é congelada",
  "admin",
  `update public.segments set stage='review' where id='${S[0]}'`,
  "não está em andamento",
)

console.log("\nLeitura pública")
const pub = await expectOk(
  "anon lê published_translations",
  "anon",
  `select work_slug, author_name, language, version, mdx, contributors from public.published_translations`,
)
pub?.rows[0]?.contributors?.length === 2 && !JSON.stringify(pub.rows[0].contributors).includes("0000")
  ? ok("site recebe os colaboradores (só nome e papéis, sem ids)")
  : bad("contributors públicos", JSON.stringify(pub?.rows[0]?.contributors))
pub?.rows.length === 1 && pub.rows[0].version === 1
  ? ok("site vê a v1 publicada")
  : bad("published_translations", JSON.stringify(pub?.rows))
await expectErr("anon não lê segmentos", "anon", `select * from public.segments`, "permission denied")
await expectErr(
  "anon não lê colunas internas da versão",
  "anon",
  `select created_by from public.translation_versions`,
  "permission denied",
)

console.log("\nNova versão (cópia) e desatualização")
const segs2 = JSON.stringify([
  { position: 0, kind: "title", text: "The Immutability of God", ast_path: "0" },
  { position: 1, kind: "paragraph", text: "It has been said by someone (corrigido)...", ast_path: "1" },
  { position: 2, kind: "quote", text: "Great God, how infinite art thou", ast_path: "2" },
])
const segsAttr = JSON.stringify([{ position: 0, kind: "attribute", text: "Augustine, Confessions", ast_path: "3@source" }])
const workAttr = (
  await db.query(
    `insert into public.works (author_id, type, slug, title) values ('${author}','article','attr','Attr') returning id`,
  )
).rows[0].id
await expectOk(
  "segmento de atributo (kind attribute) é aceito",
  "admin",
  `select public.create_source_version('${workAttr}', '<Quote source="Augustine, Confessions">x</Quote>', '${segsAttr}'::jsonb)`,
)
await expectOk(
  "admin cria versão 2 do original",
  "admin",
  `select public.create_source_version('${work}', '# mdx v2', '${segs2}'::jsonb, '{}'::jsonb, 'correção de digitação')`,
)
const ov1 = (await as("rev", `select is_outdated from public.translation_version_overview where id='${v1}'`)).rows[0]
ov1.is_outdated ? ok("v1 da tradução marcada como desatualizada") : bad("is_outdated", JSON.stringify(ov1))
const v2 = (
  await expectOk(
    "revisor cria v2 copiando a v1",
    "rev",
    `select public.create_translation_version('${work}', 'pt-BR', 'copy') as id`,
  )
).rows[0].id
const v2segs = (
  await db.query(
    `select ss.position, s.stage, s.text from public.segments s join public.source_segments ss on ss.id=s.source_segment_id where s.translation_version_id=$1 order by 1`,
    [v2],
  )
).rows
v2segs[0].stage === "review" &&
v2segs[0].text &&
v2segs[1].stage === "original" &&
v2segs[1].text === "" &&
v2segs[2].stage === "review"
  ? ok("cópia reaproveita segmentos inalterados (review) e zera os alterados (original)")
  : bad("cópia", JSON.stringify(v2segs))
const pub2 = (await as("anon", `select version from public.published_translations`)).rows
pub2.length === 1 && pub2[0].version === 1
  ? ok("site continua na v1 enquanto a v2 está em andamento")
  : bad("pub após v2", JSON.stringify(pub2))

// --- Colaboradores com texto copiado --------------------------------------------
console.log("\nColaboradores (versão copiada)")
const S2 = Object.fromEntries(
  (
    await db.query(
      `select s.id, ss.position from public.segments s join public.source_segments ss on ss.id = s.source_segment_id where s.translation_version_id = $1`,
      [v2],
    )
  ).rows.map((r) => [r.position, r.id]),
)
await expectOk(
  "admin traduz o segmento alterado da v2",
  "admin",
  `update public.segments set text='Já foi dito por alguém (corrigido)...' where id='${S2[1]}'; update public.segments set stage='review' where id='${S2[1]}';`,
)
const live = (await as("tr", `select name, roles, translations, reviews from public.version_contributors('${v2}')`)).rows
JSON.stringify(live.map((c) => [c.name, c.roles])) ===
JSON.stringify([
  ["Davi", ["translator"]],
  ["Admin", ["translator"]],
  ["rev", ["translator"]],
])
  ? ok("em andamento: tradutores da v1 mantêm o crédito do texto copiado; revisões da v1 não contam")
  : bad("live v2", JSON.stringify(live))
await expectOk("revisor aprova a v2", "rev", `update public.segments set stage='approved' where translation_version_id='${v2}'`)
await expectOk("revisor publica a v2", "rev", `select public.publish_translation_version('${v2}', '# v2')`)
const snap2 = (await as("anon", `select version, contributors from public.published_translations`)).rows[0]
snap2.version === 2 &&
JSON.stringify(snap2.contributors) ===
  JSON.stringify([
    { name: "Davi", roles: ["translator"] },
    { name: "rev", roles: ["translator", "reviewer"] },
    { name: "Admin", roles: ["translator"] },
  ])
  ? ok("v2 publicada com tradutores herdados + quem traduziu e revisou a v2")
  : bad("contributors v2", JSON.stringify(snap2))
const v1after = (
  await db.query(`select status, jsonb_array_length(contributors) as n from public.translation_versions where id=$1`, [v1])
).rows[0]
v1after.status === "archived" && v1after.n === 2
  ? ok("v1 arquivada mantém os próprios colaboradores")
  : bad("v1 arquivada", JSON.stringify(v1after))

// --- Gestão de obras -----------------------------------------------------------
console.log("\nGestão de obras")
const fm = JSON.stringify({ title: "All of Grace", description: "An earnest word.", author: "c-h-spurgeon", type: "article" })
const wsegs = JSON.stringify([
  { position: 0, kind: "title", text: "All of Grace", ast_path: "frontmatter.title" },
  { position: 1, kind: "paragraph", text: "Body.", ast_path: "1" },
])
await expectErr(
  "tradutor não cria obra",
  "tr",
  `select public.create_work('${author}', 'article', 'all-of-grace', '# x', '${wsegs}'::jsonb, '${fm}'::jsonb)`,
  "administradores",
)
const cw = (
  await expectOk(
    "admin cria obra + versão 1 numa transação",
    "admin",
    `select public.create_work('${author}', 'article', 'all-of-grace', '---\\ntitle: All of Grace\\n---\\n\\nBody.', '${wsegs}'::jsonb, '${fm}'::jsonb, '1886', 'year', 'Spurgeon Archive', 'Public domain') as id`,
  )
).rows[0].id
const cwRow = (
  await db.query(
    `select w.title, w.description, w.date_text, w.status, (select count(*)::int from public.source_versions sv where sv.work_id = w.id) as versions, (select count(*)::int from public.source_segments ss join public.source_versions sv on sv.id = ss.source_version_id where sv.work_id = w.id) as segs from public.works w where w.id = $1`,
    [cw],
  )
).rows[0]
cwRow.title === "All of Grace" &&
cwRow.description === "An earnest word." &&
cwRow.status === "draft" &&
cwRow.versions === 1 &&
cwRow.segs === 2
  ? ok("obra criada como rascunho, com título/descrição do frontmatter e 2 segmentos")
  : bad("create_work", JSON.stringify(cwRow))
await expectErr(
  "slug repetido para o mesmo autor",
  "admin",
  `select public.create_work('${author}', 'article', 'all-of-grace', '# x', '${wsegs}'::jsonb, '${fm}'::jsonb)`,
  "works_author_id_slug_key",
)
const before = (await db.query(`select count(*)::int as n from public.works`)).rows[0].n
await expectErr(
  "falha nos segmentos desfaz a obra (atômico)",
  "admin",
  `select public.create_work('${author}', 'article', 'sem-segmentos', '# x', '[]'::jsonb, '${fm}'::jsonb)`,
  "ao menos um segmento",
)
const after = (await db.query(`select count(*)::int as n from public.works`)).rows[0].n
before === after ? ok("nenhuma obra órfã após a falha") : bad("obra órfã", `${before} → ${after}`)
const fm2 = JSON.stringify({ title: "All of Grace (revised)" })
await expectOk(
  "nova versão do original",
  "admin",
  `select public.create_source_version('${cw}', '# y', '${wsegs}'::jsonb, '${fm2}'::jsonb, 'revisão')`,
)
const cw2 = (await db.query(`select title, description from public.works where id=$1`, [cw])).rows[0]
cw2.title === "All of Grace (revised)" && cw2.description === "An earnest word."
  ? ok("nova versão atualiza o título e mantém a descrição ausente no frontmatter")
  : bad("sync", JSON.stringify(cw2))

// --- Equipe do Luther ----------------------------------------------------------
console.log("\nEquipe do Luther (último admin)")
await expectErr(
  "não rebaixa o único admin",
  "service",
  `update public.app_memberships set role='reviewer' where user_id='${U.admin}' and app='luther'`,
  "ao menos um administrador",
)
await expectErr(
  "não desativa o único admin",
  "service",
  `update public.app_memberships set active=false where user_id='${U.admin}' and app='luther'`,
  "ao menos um administrador",
)
await expectErr(
  "não remove o único admin",
  "service",
  `delete from public.app_memberships where user_id='${U.admin}' and app='luther'`,
  "ao menos um administrador",
)
await expectOk(
  "admin promove o revisor a admin",
  "service",
  `update public.app_memberships set role='admin' where user_id='${U.rev}' and app='luther'`,
)
await expectOk(
  "com outro admin ativo, o primeiro pode ser rebaixado",
  "service",
  `update public.app_memberships set role='reviewer' where user_id='${U.admin}' and app='luther'`,
)
await expectErr(
  "agora o revisor promovido é o único admin",
  "service",
  `update public.app_memberships set active=false where user_id='${U.rev}' and app='luther'`,
  "ao menos um administrador",
)
await expectOk(
  "desativar um tradutor não é afetado",
  "service",
  `update public.app_memberships set active=false where user_id='${U.tr}' and app='luther'`,
)
await expectOk(
  "outros apps não são afetados",
  "service",
  `delete from public.app_memberships where user_id='${U.rev}' and app='atlas'`,
)
await expectOk(
  "restaura os papéis",
  "service",
  `update public.app_memberships set role='admin' where user_id='${U.admin}' and app='luther'; update public.app_memberships set role='reviewer' where user_id='${U.rev}' and app='luther'; update public.app_memberships set active=true where user_id='${U.tr}' and app='luther';`,
)

// --- Leitura Bíblica: sincronização -------------------------------------------
console.log("\nLeitura Bíblica (sincronização)")
const pl_P1 = "01940000-0000-7000-8000-000000000001",
  pl_P2 = "01940000-0000-7000-8000-000000000002"
const pl_ch = (id, updated, data = { title: "Plano" }, extra = {}) => ({
  kind: "enrollment",
  id,
  data,
  updated_at: updated,
  deleted_at: null,
  ...extra,
})
const pl_sync = (who, changes, since = 0) =>
  as(who, `select public.planner_sync($1::jsonb, $2) as r`, [JSON.stringify(changes), since]).then((x) => x.rows[0].r)
await expectErr("anon não sincroniza", "anon", `select public.planner_sync('[]'::jsonb)`, "permission denied")
await expectErr("anon não lê os registros", "anon", `select * from public.planner_records`, "permission denied")
let pl_r1 = await pl_sync("reader", [
  pl_ch(pl_P1, "2027-01-01T10:00:00.000Z"),
  { ...pl_ch(pl_P2, "2027-01-01T10:00:00.000Z"), kind: "check", data: { dayIndex: 0 } },
])
pl_r1.acks.length === 2 && pl_r1.acks.every((a) => a.status === "ok") && pl_r1.records.length === 2 && pl_r1.cursor > 0
  ? ok("envia dois registros e recebe os dois de volta, com o cursor")
  : bad("primeiro envio", JSON.stringify(pl_r1))
const pl_r2 = await pl_sync("reader", [], pl_r1.cursor)
pl_r2.records.length === 0 && pl_r2.cursor === pl_r1.cursor
  ? ok("nada novo depois do cursor")
  : bad("cursor", JSON.stringify(pl_r2))
const pl_r3 = await pl_sync("reader", [pl_ch(pl_P1, "2027-01-01T09:00:00.000Z", { title: "Velho" })], pl_r1.cursor)
pl_r3.acks[0].status === "stale" && pl_r3.acks[0].record.data.title === "Plano" && pl_r3.records.length === 0
  ? ok("versão mais antiga é recusada e o servidor devolve a dele")
  : bad("LWW antigo", JSON.stringify(pl_r3))
const pl_r4 = await pl_sync(
  "reader",
  [pl_ch(pl_P1, "2027-01-02T10:00:00.000Z", { title: "Novo" }, { deleted_at: "2027-01-02T10:00:00.000Z" })],
  pl_r1.cursor,
)
pl_r4.acks[0].status === "ok" &&
pl_r4.records.length === 1 &&
pl_r4.records[0].data.title === "Novo" &&
pl_r4.records[0].deleted_at
  ? ok("versão mais recente vence; a exclusão lógica vai junto")
  : bad("LWW novo", JSON.stringify(pl_r4))
const pl_r5 = await pl_sync("reader", [pl_ch(pl_P1, "2027-01-02T10:00:00.000Z", { title: "Novo" })], pl_r4.cursor)
pl_r5.acks[0].status === "ok" && pl_r5.records.length === 0
  ? ok("reenviar a mesma versão não muda nada")
  : bad("reenvio", JSON.stringify(pl_r5))
const pl_other = await pl_sync("tr", [], 0)
pl_other.records.length === 0 ? ok("outra conta não recebe os registros") : bad("isolamento", JSON.stringify(pl_other))
const pl_otherPush = await pl_sync("tr", [pl_ch(pl_P1, "2030-01-01T00:00:00.000Z", { title: "Invasor" })], 0)
const pl_mine = (await as("reader", `select data->>'title' as t from public.planner_records where id='${pl_P1}'`)).rows
pl_otherPush.acks[0].status === "ok" && pl_mine.length === 1 && pl_mine[0].t === "Novo"
  ? ok("o mesmo id em outra conta é outro registro (não sobrescreve)")
  : bad("mesmo id", JSON.stringify(pl_mine))
await expectErr(
  "não grava registro em nome de outra conta",
  "tr",
  `insert into public.planner_records (user_id, kind, id, data, updated_at) values ('${U.reader}', 'check', gen_random_uuid(), '{}', now())`,
  "row-level security",
)
await expectErr("não apaga registros (exclusão é lógica)", "reader", `delete from public.planner_records`, "permission denied")
await expectErr(
  "não troca o dono",
  "reader",
  `update public.planner_records set user_id='${U.tr}' where id='${pl_P1}'`,
  "O dono do registro",
)
await expectErr(
  "tipo desconhecido é recusado",
  "reader",
  `select public.planner_sync('[{"kind":"x","id":"${pl_P1}","data":{},"updated_at":"2027-01-01T00:00:00Z"}]'::jsonb)`,
  "invalid input value",
)
await expectErr(
  "dados que não são objeto são recusados",
  "reader",
  `select public.planner_sync('[{"kind":"check","id":"${pl_P1}","data":[1],"updated_at":"2027-01-01T00:00:00Z"}]'::jsonb)`,
  "Registro inválido",
)
const pl_page = await as("reader", `select public.planner_sync('[]'::jsonb, 0, 1) as r`)
pl_page.rows[0].r.records.length === 1 && pl_page.rows[0].r.more === true
  ? ok('paginação: limite e "more"')
  : bad("paginação", JSON.stringify(pl_page.rows[0].r))

// --- Leitura Bíblica: lembretes push ------------------------------------------
console.log("\nLeitura Bíblica (lembretes push)")
const pu_key = "B" + "A".repeat(86),
  pu_auth = "C".repeat(22)
const pu_sub = (who, endpoint, extra = "") =>
  as(who, `select (public.planner_push_subscribe('${endpoint}', '${pu_key}', '${pu_auth}'${extra})).*`)
await expectErr(
  "anon não assina",
  "anon",
  `select public.planner_push_subscribe('https://push.example/a', '${pu_key}', '${pu_auth}', 'America/Sao_Paulo')`,
  "permission denied",
)
await expectErr(
  "fuso desconhecido é recusado",
  "reader",
  `select public.planner_push_subscribe('https://push.example/a', '${pu_key}', '${pu_auth}', 'Marte/Olimpo')`,
  "Fuso horário desconhecido",
)
await expectErr(
  "endpoint precisa ser https",
  "reader",
  `select public.planner_push_subscribe('http://push.example/a', '${pu_key}', '${pu_auth}', 'UTC')`,
  "planner_push_endpoint",
)
await expectErr(
  "chave malformada é recusada",
  "reader",
  `select public.planner_push_subscribe('https://push.example/a', 'xyz', '${pu_auth}', 'UTC')`,
  "planner_push_p256dh",
)
let pu_r = await pu_sub("reader", "https://push.example/a", `, 'America/Sao_Paulo', '07:30'`)
pu_r.rows[0].remind_at === "07:30:00" && pu_r.rows[0].enabled
  ? ok("assina com fuso e horário")
  : bad("assinar", JSON.stringify(pu_r.rows))
pu_r = await pu_sub("reader", "https://push.example/a")
pu_r.rows[0].remind_at === "07:30:00" && pu_r.rows[0].time_zone === "America/Sao_Paulo"
  ? ok("reassinar sem valores mantém fuso e horário")
  : bad("reassinar", JSON.stringify(pu_r.rows))
pu_r = await pu_sub("reader", "https://push.example/b", `, null, null, null, null, 'https://push.example/a'`)
const pu_all = (await as("service", `select endpoint, remind_at from public.planner_push_subscriptions`)).rows
pu_all.length === 1 && pu_all[0].endpoint === "https://push.example/b" && pu_all[0].remind_at === "07:30:00"
  ? ok("renovação troca o endpoint e herda o horário")
  : bad("renovação", JSON.stringify(pu_all))
const pu_other = (await as("tr", `select * from public.planner_push_subscriptions`)).rows
pu_other.length === 0 ? ok("outra conta não vê a assinatura") : bad("isolamento push", JSON.stringify(pu_other))
await as("tr", `delete from public.planner_push_subscriptions`)
;(await as("service", `select count(*)::int as n from public.planner_push_subscriptions`)).rows[0].n === 1
  ? ok("outra conta não apaga a assinatura")
  : bad("delete de outra conta", "")
await expectErr(
  "não troca chaves por update direto",
  "reader",
  `update public.planner_push_subscriptions set endpoint = 'https://evil.example/x'`,
  "permission denied",
)
await expectOk("ajusta o horário por update", "reader", `update public.planner_push_subscriptions set remind_at = '08:00'`)
await expectErr(
  "authenticated não lista os lembretes devidos",
  "reader",
  `select * from public.planner_due_reminders()`,
  "permission denied",
)
// 08:00 em São Paulo (UTC-3) = 11:00 UTC
const pu_due = (t) =>
  as("service", `select id, local_date::text as d from public.planner_due_reminders('${t}')`).then((x) => x.rows)
;(await pu_due("2027-03-10T10:59:00Z")).length === 0 ? ok("antes do horário: nada") : bad("antes", "")
const pu_d1 = await pu_due("2027-03-10T11:10:00Z")
pu_d1.length === 1 && pu_d1[0].d === "2027-03-10"
  ? ok("no horário: devido, com a data local")
  : bad("no horário", JSON.stringify(pu_d1))
;(await pu_due("2027-03-10T13:30:00Z")).length === 0 ? ok("mais de 2 h depois: não sai") : bad("janela", "")
await as("service", `update public.planner_push_subscriptions set last_sent_on = '2027-03-10'`)
;(await pu_due("2027-03-10T11:20:00Z")).length === 0 ? ok("um lembrete por dia") : bad("um por dia", "")
;(await pu_due("2027-03-11T11:20:00Z")).length === 1 ? ok("no dia seguinte, de novo") : bad("dia seguinte", "")
await as("reader", `update public.planner_push_subscriptions set remind_at = '23:30'`)
const pu_d2 = await pu_due("2027-03-12T02:45:00Z") // 23:45 do dia 11 em São Paulo
pu_d2.length === 1 && pu_d2[0].d === "2027-03-11"
  ? ok("perto da meia-noite usa a data local")
  : bad("meia-noite", JSON.stringify(pu_d2))
pu_r = await pu_sub("tr", "https://push.example/b", `, 'UTC'`)
const pu_moved = (
  await as("service", `select user_id from public.planner_push_subscriptions where endpoint = 'https://push.example/b'`)
).rows
pu_moved.length === 1 && pu_moved[0].user_id === U.tr
  ? ok("outra conta no mesmo navegador assume a assinatura")
  : bad("troca de conta", JSON.stringify(pu_moved))
await as("tr", `update public.planner_push_subscriptions set enabled = false`)
;(await pu_due("2027-03-12T07:10:00Z")).length === 0 ? ok("desativado: não sai") : bad("desativado", "")
await expectOk("remove a própria assinatura", "tr", `delete from public.planner_push_subscriptions`)

// --- Livro-razão (ledger) e leptos da Leitura Bíblica ----------------------------
console.log("\nLivro-razão e leptos da Leitura Bíblica")
const lg_settle = (user, date, status) =>
  as("service", `select public.planner_settle_day('${U[user]}', '${date}', 'America/Sao_Paulo', '${status}') as r`).then(
    (x) => x.rows[0].r,
  )
const lg_wallet = (who) => as(who, `select public.my_wallet() as w`).then((x) => x.rows[0].w)
await expectErr("a API não expõe o schema ledger", "rev", `select * from ledger.tokens`, "permission denied")
await expectErr("anon também não", "anon", `select * from ledger.transactions`, "permission denied")
await expectErr(
  "a conta não resolve o próprio dia",
  "rev",
  `select public.planner_settle_day('${U.rev}', '2027-03-01', 'UTC', 'commented')`,
  "permission denied",
)
await expectErr(
  "a conta não chama o livro-razão",
  "rev",
  `select ledger.reward('${U.rev}', 100, 'planner', 'planner.day_completed', 'x')`,
  "permission denied",
)
let lg_w = await lg_wallet("rev")
lg_w.balance === 0 && lg_w.transactions.length === 0
  ? ok("sem carteira: saldo zero")
  : bad("carteira vazia", JSON.stringify(lg_w))
let lg_r = await lg_settle("rev", "2027-03-01", "missed")
lg_r.outcome === "missed" && lg_r.balance === 0
  ? ok("sem saldo, dia sem leitura não cobra (saldo não fica negativo)")
  : bad("sem saldo", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-02", "commented")
lg_r.outcome === "rewarded" && lg_r.balance === 1
  ? ok("leu no dia e comentou: +1 lepto")
  : bad("recompensa", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-02", "commented")
lg_r.changed === false && lg_r.balance === 1 ? ok("o mesmo dia não paga duas vezes") : bad("idempotência", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-03", "read")
lg_r.outcome === "read" && lg_r.balance === 1
  ? ok("leu sem comentário: dia concluído, sem lepto")
  : bad("sem comentário", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-03", "commented")
lg_r.outcome === "rewarded" && lg_r.balance === 2
  ? ok("comentou depois, no mesmo dia: recebe")
  : bad("comentou depois", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-04", "rest")
lg_r.outcome === "rest" && lg_r.balance === 2 ? ok("folga: nada muda") : bad("folga", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-05", "missed")
lg_r.outcome === "charged" && lg_r.balance === 1
  ? ok("dia de leitura sem leitura: -1 lepto")
  : bad("cobrança", JSON.stringify(lg_r))
lg_r = await lg_settle("rev", "2027-03-05", "commented")
lg_r.changed === false && lg_r.outcome === "charged"
  ? ok("dia cobrado não vira recompensa")
  : bad("dia fechado", JSON.stringify(lg_r))
await lg_settle("rev", "2027-03-06", "missed")
lg_r = await lg_settle("rev", "2027-03-07", "missed")
lg_r.outcome === "missed" && lg_r.balance === 0
  ? ok("leu ontem, não leu hoje: carteira volta a zero e para aí")
  : bad("zera", JSON.stringify(lg_r))
await expectErr(
  "situação inválida é recusada",
  "service",
  `select public.planner_settle_day('${U.rev}', '2027-03-08', 'UTC', 'whatever')`,
  "inválida",
)
lg_w = await lg_wallet("rev")
const lg_kinds = lg_w.transactions.map((t) => `${t.kind}:${t.direction}`)
lg_w.balance === 0 &&
lg_kinds.join(",") === "charge:out,charge:out,reward:in,reward:in" &&
lg_w.transactions.every((t) => t.tokens.length === 1)
  ? ok("extrato: cada lepto recebido e cobrado, com número de série")
  : bad("extrato", JSON.stringify(lg_kinds))
const lg_serials = lg_w.transactions.map((t) => t.tokens[0])
lg_serials[0] === lg_serials[3] || lg_serials[1] === lg_serials[2] || new Set(lg_serials).size < 4
  ? ok("o lepto cobrado é o mesmo que tinha sido recebido (volta ao tesouro)")
  : bad("séries", JSON.stringify(lg_serials))
const lg_days = (await as("rev", `select local_date::text as d, outcome from public.planner_days order by 1`)).rows
lg_days.length === 7 ? ok("a conta vê o resultado de cada dia") : bad("planner_days", JSON.stringify(lg_days))
;(await as("tr", `select count(*)::int as n from public.planner_days`)).rows[0].n === 0
  ? ok("outra conta não vê")
  : bad("RLS planner_days", "")
let lg_s = (await as("anon", `select public.token_supply() as s`)).rows[0].s
lg_s.max_supply === 768000000 && lg_s.minted === lg_s.treasury + lg_s.circulating && lg_s.circulating === 0
  ? ok("oferta pública: teto de 1.000 talentos; emitido = tesouro + em circulação")
  : bad("token_supply", JSON.stringify(lg_s))
// O tesouro reaproveita os leptos devolvidos antes de emitir
const lg_minted = lg_s.minted
await lg_settle("tr", "2027-03-02", "commented")
lg_s = (await as("anon", `select public.token_supply() as s`)).rows[0].s
lg_s.minted === lg_minted && lg_s.circulating === 1
  ? ok("paga com lepto devolvido, sem emitir")
  : bad("reuso", JSON.stringify(lg_s))
await expectErr("transações são imutáveis", "service", `update ledger.transactions set amount = 99`, "imutável")
await expectErr("movimentos não são apagados", "service", `delete from ledger.movements`, "imutável")
await expectErr("lepto só muda de carteira", "service", `update ledger.tokens set minted_at = now()`, "só muda de carteira")
await expectErr(
  "não transfere sem saldo",
  "service",
  `select ledger.transfer('${U.rev}', '${U.tr}', 1, 'planner', 'planner.gift', 'g1')`,
  "Saldo insuficiente",
)
const lg_t = (await as("service", `select ledger.transfer('${U.tr}', '${U.rev}', 1, 'planner', 'planner.gift', 'g1') as t`))
  .rows[0].t
lg_t && (await lg_wallet("rev")).balance === 1 && (await lg_wallet("tr")).balance === 0
  ? ok("transferência entre contas (para apps específicos)")
  : bad("transfer", "")
// Teto: com a oferta esgotada e o tesouro vazio, não paga
await as(
  "service",
  `create or replace function ledger.max_supply() returns bigint language sql immutable set search_path = '' as $$ select (select count(*) from ledger.tokens) $$`,
)
lg_r = await lg_settle("admin", "2027-03-02", "commented") // usa o último lepto devolvido ao tesouro
const lg_r2 = await lg_settle("admin", "2027-03-03", "commented")
lg_r.outcome === "rewarded" && lg_r2.outcome === "treasury_empty" && lg_r2.balance === 1
  ? ok("teto atingido: paga com o que voltou ao tesouro e depois para")
  : bad("teto", JSON.stringify(lg_r))
await as(
  "service",
  `create or replace function ledger.max_supply() returns bigint language sql immutable set search_path = '' as $$ select 768000000::bigint $$`,
)
// Pendentes do cron: só quem tem saldo, com o fuso do plano ativo
await as(
  "service",
  `insert into public.planner_records (user_id, kind, id, data, updated_at) values ('${U.rev}', 'enrollment', gen_random_uuid(), '{"status":"active","timeZone":"America/Sao_Paulo"}', now())`,
)
const lg_p = (
  await as("service", `select user_id, time_zone, local_date::text as d from public.planner_pending_days('2027-03-09T15:00:00Z')`)
).rows.filter((r) => r.user_id === U.rev)
lg_p.length === 1 && lg_p[0].time_zone === "America/Sao_Paulo" && lg_p[0].d === "2027-03-08"
  ? ok("cron: contas com saldo e dia de ontem em aberto, no fuso do plano")
  : bad("pendentes", JSON.stringify(lg_p))
await lg_settle("rev", "2027-03-08", "rest")
;(
  await as(
    "service",
    `select count(*)::int as n from public.planner_pending_days('2027-03-09T15:00:00Z') where user_id = '${U.rev}'`,
  )
).rows[0].n === 0
  ? ok("dia resolvido sai da lista")
  : bad("pendentes resolvidos", "")
await expectErr("a conta não lista pendentes", "rev", `select * from public.planner_pending_days()`, "permission denied")

console.log(`\n${pass} ok, ${fail} falha(s)`)
process.exit(fail ? 1 : 0)
