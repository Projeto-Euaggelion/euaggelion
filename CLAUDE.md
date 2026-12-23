# Projeto Euaggelion

Documento vivo de arquitetura e decisões. É carregado em toda sessão do Claude Code neste
repositório e deve ser atualizado sempre que uma decisão for tomada ou revista.

## Visão

O Euaggelion é um conjunto de aplicações: site, Luther (tradução/revisão), comentário bíblico,
leitor bíblico, dicionário, cronologia, atlas etc. **Cada app tem seus próprios recursos, mas todos
compartilham a mesma UI** (`packages/ui`). O primeiro app é o **Luther**, para traduzir e revisar
textos de autores clássicos do cristianismo (sermões, artigos e comentários).

## Stack

- **Next.js** (App Router) + **TypeScript**
- **shadcn/ui** + Tailwind CSS v4
- **Supabase**: Postgres, Auth e RLS
- **DeepSeek API** para tradução assistida, chamada **somente no servidor**
- **MDX** como formato de conteúdo, do original à tradução publicada
- **Tiptap (ProseMirror)** no editor de tradução (etapa 5)
- **Mailgun** para e-mails transacionais (notificações)
- **pnpm workspaces** + **Turborepo**
- **Cloudflare Workers** em produção, um Worker por app (OpenNext; ver "Deploy")

> A versão do Next.js usada aqui tem mudanças incompatíveis com versões anteriores. Consulte
> `apps/luther/AGENTS.md` e `node_modules/next/dist/docs/` antes de escrever código.

## Estrutura do monorepo

```
apps/site        Zona principal (/): site público, /login único, rotas de auth, /sem-acesso
apps/luther      Zona /luther: tradução/revisão (só para a equipe)
apps/planner     Leitura Bíblica (planos de leitura): público, sem conta na fase 1 (IndexedDB)
apps/wallet      Carteira (planejado): transações da conta, selos e conquistas de todo o Euaggelion
apps/…           Demais apps (comentário, leitor, cronologia, atlas…), cada um na sua zona
packages/ui      UI compartilhada: shadcn/ui, tema, tokens e o shell dos apps
packages/auth    Autenticação/autorização (somente servidor): clientes Supabase, proxy, DAL
packages/mdx     Convenções MDX: schema do frontmatter, parser/segmentador, componentes
packages/bible   Núcleo bíblico: livros, versificação, nomes pt-BR/en, referências (sem dados)
packages/reading Motor dos planos de leitura (app Leitura Bíblica): ordens, gerador, calendário
packages/tokens  Tokens do Euaggelion (lepto…talento): denominações e formatação (sem dados)
packages/db      Registro dos apps (ids, caminhos, acesso), tipos gerados do Supabase
packages/importer Conversão do acervo legado (content/) para MDX e importação no Supabase
supabase/        Migrations (Supabase CLI)
content/         Acervo legado de textos-fonte (ver abaixo)
```

## Aplicações, login único e autorização

**Multi-zones (Next.js):** todos os apps são servidos no **mesmo domínio**, cada um no seu
caminho.
- `apps/site` é a zona principal. Ela serve `/`, `/login`, `/auth/callback`, `/auth/signout` e
  `/sem-acesso`.
- **Em produção** cada zona é um Worker com a sua rota no domínio (`/luther*` → Worker do
  Luther; o resto → site). **Em dev/testes** o site encaminha `/luther/*` para `LUTHER_ORIGIN` por
  `rewrites` (padrão `http://localhost:3001` em `next dev`; no build, só se a variável existir).
- Cada app roda com `basePath` igual ao seu caminho (ex.: `basePath: "/luther"`). Em dev: site na
  porta 3000 e Luther na 3001; acesse sempre pela 3000.
- Links entre zonas usam `<a>` (navegação "hard"), não `<Link>`.
- Ids, caminhos e regra de acesso de cada app ficam em `@euaggelion/db/apps`
  (`EUAGGELION_APP_CONFIG`), espelhando o enum `public.euaggelion_app`.

**Login único:** uma conta (Supabase Auth) vale para todo o Euaggelion. Como o domínio é um só, o
cookie de sessão também é. O logout (`POST /auth/signout`) encerra a sessão em todos os apps.

**Acesso por app:** `app_memberships` (usuário × app × papel). Uma mesma conta pode ter acesso a
um app e não a outro. Apps `public` são abertos; apps `members` (ex.: Luther) exigem membership
ativa. Os papéis do Luther são `admin`, `translator` e `reviewer`.

**As permissões são conferidas exclusivamente no servidor:**
- `proxy.ts` de cada zona: renova a sessão. No Luther, também exige login (checagem otimista) e
  redireciona para `/login?next=…`.
- DAL em `@euaggelion/auth/access` (`server-only`):
  - `getAccount()`;
  - `getAppRole(app)`;
  - `getAccessibleApps()`;
  - `requireAppAccess(app, { roles })`: sem login vai para `/login`, sem acesso vai para
    `/sem-acesso?app=…`.

  No Luther, use `requireLuther(roles?)` em layouts, páginas, **cada** Server Action e cada
  Route Handler.
- `app_memberships` **não tem grants para `anon`/`authenticated`**: só o servidor a lê, com
  `SUPABASE_SECRET_KEY`.
- Os helpers de papel usados nas policies ficam no schema `private`, fora da API (PostgREST).
- **O client nunca recebe papéis nem regras.** Ele recebe só dados de exibição (nome, e-mail) e a
  lista de apps que pode abrir. Quando a UI precisa de algo como "pode aprovar", o servidor
  calcula um booleano e revalida na ação.
- A leitura da sessão fica dentro de `<Suspense>`, e `createSupabaseServerClient()` chama
  `connection()` (padrão do Cache Components, hoje desligado; ver "Deploy").
- O parâmetro `next` do login passa por `safeNextPath` (só caminhos do próprio domínio; evita open
  redirect).

## UI compartilhada (`packages/ui`)

- **shadcn/ui** (estilo `radix-nova`) fica em `packages/ui/src/components`. Para adicionar um
  componente, rode o CLI **dentro de `packages/ui`**: `pnpm dlx shadcn@latest add <nome>`.
  Nos apps, importe de `@euaggelion/ui/components/<nome>`.
- **Tema** em `packages/ui/src/styles/globals.css`. Cada app só faz
  `@import "@euaggelion/ui/globals.css"`.
  - Cor principal do Euaggelion: **`#d12026`** (`--brand`, `oklch(0.553 0.209 26.33)`), usada como
    `primary`, `ring` e `sidebar-primary`.
  - **O modo escuro é o padrão** (`next-themes`, `defaultTheme="dark"`). O modo claro continua
    disponível pelo menu do usuário.
  - Fonte: Inter.
- **Shell** (`@euaggelion/ui/shell/*`), igual em todos os apps:
  - **Trilho externo**: seletor das aplicações do Euaggelion (`shell/apps.ts`: nome, ícone,
    caminho). Mostra apenas os apps recebidos em `apps`, uma lista calculada no servidor por
    `getAccessibleApps()`. Apps com `status: "soon"` aparecem desabilitados.
  - **Sidebar interna**: navegação e funções do app aberto. Cada app fornece a sua (ex.:
    `apps/luther/src/components/luther-sidebar.tsx`).
  - `AppShell` (`currentApp`, `sidebar`, `user` = { name, email } ou `null`, `apps`, `links?`, `homeHref?`,
    `signInHref?`) compõe os dois níveis. `AppHeader` é o cabeçalho padrão da área de conteúdo. `NavUser` é o
    menu do usuário (perfil, notificações, tema, sair → `/auth/signout`); sem conta (`user: null`) mostra
    "Sem conta", o tema e, com `signInHref`, "Entrar".
  - Links do trilho: `resolveAppLinks({ origin, overrides })` (`@euaggelion/db/apps`).
    `EUAGGELION_APP_URLS` (`planner=https://leiturabiblica…`) aponta os apps servidos fora do caminho
    padrão; um app em outro domínio passa `origin` = `EUAGGELION_URL`.

### `content/` (acervo legado)

Contém textos raspados de fontes públicas: sermões (ex.: Spurgeon), o comentário de Kretzmann,
verbetes de dicionário e algumas traduções pt-BR. São arquivos `.md` em texto bruto, com quebras
de linha fixas e cabeçalhos informais. **Não é MDX válido nem segue o schema abaixo.** Serve de
material de importação para o Luther: a importação normaliza cada texto para MDX e cria a obra no
Supabase. A fonte da verdade passa a ser o Supabase.

**Importação (`packages/importer`)**, em duas fases:
1. `pnpm import:convert [--author <pasta>] [--limit N]` converte `content/sermons/en-US/<pasta>/*.md`
   para `content/mdx/sermons/<autor>/<slug>.mdx` e grava `report.json`.
   - Faz: cabeçalho → frontmatter (título, fonte, data, copyright → `credits`); remove o bloco de
     autoria; desfaz as quebras de linha; remove ênfases desbalanceadas; escapa `{ } <`.
   - É heurística. **Revise os arquivos no git antes de aplicar**; o relatório lista avisos
     (sem data, HTML bruto, aviso de copyright).
2. `pnpm import:apply [--author <slug>] [--dry-run]` cria autores e obras (rascunho) via
   `create_work`.
   - Usa `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SECRET_KEY` do `.env` da raiz.
   - É idempotente: pula obras cujo autor+slug já existe.
- Autores do acervo e o tipo padrão por autor ficam em `src/authors.ts` e `src/cli.ts`.
- Ainda não converte o comentário de Kretzmann, o dicionário nem as traduções pt-BR existentes.
- ~50 sermões de Spurgeon trazem aviso de copyright de edição moderna (Tony Capoccia, 2000):
  confirme os direitos antes de publicar.

## Modelo de domínio

```
Autor
 └─ Obra (EN, sempre)            tipo: sermon | article | commentary
     ├─ Versões da fonte         v1, v2... (correções no original; cada versão é imutável)
     └─ Tradução                 no máximo UMA por idioma (UNIQUE work_id + language)
         └─ Versões da tradução  retraduzir cria uma nova versão, não uma nova tradução
             └─ Segmentos        cada um passa pelo fluxo editorial
                  ├─ Revisões    histórico (origem: ai | human)
                  └─ Comentários threads de discussão
```

- O idioma de origem é sempre o **inglês**. O par principal é EN → pt-BR, mas o modelo aceita
  *n* idiomas de destino.
- **Uma única versão publicada por tradução**. Publicar uma nova versão arquiva a anterior.
- Uma nova versão pode **copiar a anterior** (os segmentos voltam para `review`) ou **começar do
  zero** (os segmentos ficam em `original`).
- Cada versão da tradução registra a versão da fonte em que se baseia. Se a fonte mudar, a
  tradução é marcada como **desatualizada**.

### Metadados da obra

| Campo | Local | Traduzível |
|---|---|---|
| autor | `authors` | não |
| tipo | obra | rótulo localizado |
| título, descrição | obra + versão da tradução (segmentos `title` / `description`) | sim |
| data | obra, precisão variável (`1857`, `1857-03`, `1857-03-15`) | não |
| fonte | obra | não |
| créditos | obra (edição em inglês) + versão da tradução (`credits`, texto livre) | — |
| colaboradores | versão da tradução: tradutores e revisores, derivados do histórico (ver abaixo) | — |
| status | obra (`draft`, `active`, `archived`); versão (`in_progress`, `published`, `archived`) | — |

### Colaboradores da versão

Quem traduziu e revisou faz parte dos metadados da versão publicada. A lista é **derivada do que
cada pessoa fez**, não do papel da conta:
- **tradutor**: editou o texto (à mão ou aplicando sugestão da IA) com o segmento em `original` ou
  `translation`;
- **revisor**: editou o texto em `review`/`discussion`/`approved`, ou fez uma transição reservada a
  revisores (aprovar, devolver, fechar discussão, reabrir);
- texto copiado da versão anterior (modo `copy`) mantém o crédito dos tradutores de origem.
  Hoje isso vale para todos os tradutores da versão anterior, mesmo os de segmentos que mudaram;
  as revisões antigas não contam, porque a nova versão é revisada de novo.

Fontes: `segment_revisions` (com a etapa no momento da edição) e `stage_events`. Em andamento, a
lista vem de `version_contributors(version_id)`. Na publicação, `publish_translation_version` a
congela em `translation_versions.contributors` (`[{ name, roles }]`, sem ids), e o site a lê em
`published_translations.contributors`. Na etapa 7, o MDX publicado leva a mesma lista no
frontmatter (`translation.contributors`). `translator_id`/`reviewer_id` ficam como responsáveis
designados (opcionais), e `credits` como texto livre adicional.

## Fluxo editorial (por segmento)

```
original ─► translation ─► review ─► approved
                ▲            │  ▲
                └── discussion ◄┘
```

| Etapa | Significado | Quem move |
|---|---|---|
| `original` | ainda não traduzido | — |
| `translation` | rascunho (IA ou humano) | tradutor |
| `review` | aguardando revisão | tradutor envia, revisor atua |
| `discussion` | dúvida aberta com thread de comentários | qualquer um abre, revisor fecha |
| `approved` | final | revisor/admin |

O status da versão é derivado dos segmentos. Toda transição fica registrada em `stage_events`.

**Regras de conclusão:**
- Um segmento **não pode ser aprovado** enquanto houver thread aberta **na tradução** desse
  segmento.
- A tradução (versão) **só pode ser concluída/publicada** com todos os segmentos `approved` e
  **nenhuma** thread aberta na tradução.
- Threads **não alteram a etapa** do segmento. `discussion` é marcada explicitamente.
- Threads **no original (EN)** são permitidas e **não criam pendências**.

## Editor e comentários

- **Duas colunas por segmento**: original (EN) à esquerda, em tom mais discreto e imutável;
  tradução à direita, editável. Cada segmento mostra a etapa (indicador na margem e menu
  "Mover para") e a ação "Aprovar".
- **Barra de seleção**: ao selecionar um trecho aparece a barra flutuante. **Comentário** é a ação
  principal (vale nos dois lados). Na tradução, a barra também mostra a formatação que o MDX
  representa: negrito, itálico, link, nota de rodapé e `<Scripture>`. Não há fonte, cor,
  sublinhado nem alinhamento.
- **Threads ancoradas em trechos**: a seleção fica restrita a um segmento. A âncora guarda o
  trecho citado + prefixo/sufixo + offsets, para ser recalculada após edições. Se o trecho deixar
  de existir, a thread fica "desancorada" mas continua visível no segmento.
- **Painel lateral** com três abas:
  - Comentários: abertas, resolvidas ou todas; responder, @menções, resolver/reabrir.
  - IA: sugestões do DeepSeek, com "Outra sugestão", "Ver diferenças" e "Substituir".
  - Histórico do segmento.
- **Notificações** de @menções e respostas: no app (sino) e por **e-mail via Mailgun**.

O editor (`/works/[workId]/[lang]/v/[version]`) ainda usa dados de demonstração
(`apps/luther/src/lib/demo`); passa a ler o Supabase na etapa 5.

## MDX

Implementado em `packages/mdx` (testes: `pnpm --filter @euaggelion/mdx test`). Use
`@euaggelion/mdx` no servidor; em Client Components, importe só `@euaggelion/mdx/schema`
(constantes e tipos, sem o parser).

- **Parse** (`parseMdx`): `unified` + `remark-parse` + `remark-mdx` + `remark-gfm` +
  `remark-frontmatter`.
  - CRLF e BOM são normalizados; `source` é o texto a gravar em `source_versions.mdx`.
  - Erro de sintaxe lança `MdxSyntaxError` (com linha e coluna).
- **Frontmatter** validado por `frontmatterSchema` (zod): `title`, `author`, `type` (obrigatórios),
  `description`, `date` (`AAAA`, `AAAA-MM` ou `AAAA-MM-DD`; `datePrecision()` deriva a precisão),
  `source`, `credits`, `slug`. Problemas vêm em `frontmatterIssues` e não impedem a segmentação.
- **Segmentação** por bloco folha, na ordem do documento:
  - `title` e `description` do frontmatter;
  - `heading`; `paragraph` (inclui células de tabela);
  - `list_item` (cada parágrafo de um item);
  - `quote` (blockquote, `<Quote>`, `<Scripture>` em bloco);
  - `footnote` (cada parágrafo da definição `[^n]:`);
  - `attribute` (atributos traduzíveis de componentes).

  O texto do segmento é o MDX do conteúdo, com a formatação inline e sem marcadores de bloco
  (`>`, `-`, recuo). `ast_path` é a chave estável do segmento: índices dos nós (`"4.0"`),
  `"<caminho>@<atributo>"` ou `"frontmatter.title"`.
- **Não traduzíveis:** `import`/`export`, código, expressões `{…}`, imagens sem texto e atributos
  não marcados como traduzíveis. Ficam fora dos segmentos e nunca vão para a IA.
- **Reconstrução** (`reconstructMdx(original, { [ast_path]: texto }, { allowMissing?, frontmatter? })`):
  - substitui só o intervalo de cada segmento no texto original, reaplicando os marcadores nas
    linhas de continuação; tudo o mais é preservado byte a byte;
  - sem mudanças, a saída é idêntica ao original;
  - o frontmatter é editado no YAML, e `frontmatter` acrescenta campos (ex.: `language`);
  - erros: lança `ReconstructError` para `ast_path` desconhecido, segmento faltando (salvo
    `allowMissing`, usado na pré-visualização) ou estrutura alterada.
- **Validação** (`validateTranslation(original, tradução, kind)`): confere MDX válido, a mesma
  estrutura de bloco e a mesma marcação inline (links, notas `[^n]`, código, expressões, componentes
  com os atributos não traduzíveis, ênfases). Use-a na saída da IA e ao salvar edições.

Componentes iniciais, compartilhados entre Luther (preview) e site via `packages/mdx`:

| Componente | Uso |
|---|---|
| `<Scripture ref="John 3:16">…</Scripture>` | citação bíblica; `ref` localizado automaticamente |
| `<Quote source="…">…</Quote>` | citação de outro autor |
| `<Note>…</Note>` | nota editorial do Euaggelion |
| Notas de rodapé GFM `[^1]` | notas do autor; cada uma é um segmento |

O registro fica em `MDX_COMPONENTS` (`schema.ts`): o `kind` dos segmentos internos e os
atributos traduzíveis (hoje, `source` de `<Quote>`). Os componentes React ficam para a
pré-visualização (etapa 7).

## Bíblia (`packages/bible`)

Núcleo bíblico compartilhado (leitor, Luther, comentário, dicionário). Sem dependências e sem
dados: roda no servidor e no client. Testes: `pnpm --filter @euaggelion/bible test`.
Partes portadas de [trekhleb/bible-cross-references](https://github.com/trekhleb/bible-cross-references)
(MIT; aviso em `packages/bible/LICENSE-THIRD-PARTY.md`).

- **Livros:** os 66 do cânon protestante com ids **OSIS** (`Gen`, `1Cor`, `John`), testamento e os 10
  gêneros (`getBookGenre`), na ordem canônica.
- **Versificação canônica: KJV** (1.189 capítulos, 31.102 versículos). Todo versículo tem um índice
  denso (`VerseIndex`, Gn 1:1 = 0, Jo 3:16 = 26.136). Dados bíblicos (versículos, referências
  cruzadas) e URLs usam essa numeração, qualquer que seja a tradução exibida.
- **Nomes** em pt-BR (`ptBooks`) e inglês (`enBooks`). A busca aceita abreviações e ignora acentos,
  exceto onde o acento decide: `Jo` = João, `Jó` = Jó.
- **Referências** (`BibleReference`: livro, capítulo, versículo opcional e fim opcional):
  - `parseReference(texto, nomes)` lê `João 3:16`, `jo 3 16`, `1co13`, `Gn 1:31-2:3`, `Sl 23-24`,
    `1º Coríntios 13:4-7`, `Jo 3,16` e confere se capítulo e versículo existem; os erros são dados
    (`unknown-book`, `ambiguous-book`, `no-such-verse`, `invalid-range`…), não frases;
  - `formatReference(ref, nomes, { abbreviated? })` → `João 3:16–18`, `Jo 3:16–18`, `Salmo 23`;
  - `localizeReference("John 3:16-18", enBooks, ptBooks)` → `João 3:16–18` (para o `ref` de
    `<Scripture>`: o original é lido em inglês e exibido em pt-BR);
  - `referenceRange` / `referenceFromRange` convertem para índices e de volta;
  - OSIS (`John.3.16`, `Rom.1.19-Rom.1.20`): `toOsis`, `parseOsis` e `parseOsisRange` (este aceita
    intervalos entre livros, como no OpenBible).
- Conferido com as 344.799 referências cruzadas do OpenBible: todas são lidas, exceto 5 que citam
  `3John.1.15` (na KJV, parte de 1:14). A importação (etapa 2) remapeia esse versículo, como o
  projeto original.

## Leitura Bíblica (`apps/planner` + `packages/reading`)

Planner de leitura bíblica: em `leiturabiblica.euaggelion.com.br` e, depois da migração,
`euaggelion.com.br/leiturabiblica`. App público; funciona sem conta (IndexedDB) e a conta só serve
para sincronizar. Escopo combinado:
- **Fase 1 (local):** planos, configuração, leitura do dia (só as passagens, com links para
  biblia.euaggelion.com.br), cronômetro, progresso, sequência de dias, estatísticas, PWA offline.
- **Fase 2:** conta (cadastro aberto por magic link; acesso por app continua granular) e sincronização.
- **Fase 3:** lembretes push (só com conta). **Fase 4:** gamificação e compartilhamento.

Planos em dois eixos: **ordem** (capa a capa, cronológica, mista, M'Cheyne, por gêneros) ×
**duração** (30, 90 ou 100 dias, anual, bienal). O gerador distribui a ordem pelos dias equilibrando
versículos.

- **Sequência cronológica** (`src/chronological.ts`): trechos em ordem dos acontecimentos, por era;
  narrativas paralelas lidas em sequência (Samuel/Reis e Crônicas; Evangelhos em harmonia), profetas
  e salmos no período provável, cartas dentro de Atos. As posições disputadas têm `note` com a
  alternativa. É rascunho editorial, **pendente de revisão**. O teste garante que cada versículo
  aparece exatamente uma vez.
- **Motor** (`@euaggelion/reading`, TS puro; roda no navegador e, na fase 3, no servidor dos lembretes):
  - ordens (`PlanOrder`): `canonical`, `chronological`, `mixed` (`ot-nt`, `ot-nt-wisdom`,
    `four-tracks`), `genres`, `genre-week` (cada dia da semana um gênero; exige `startDate`) e
    `books` (plano personalizado gerado). M'Cheyne espera a transcrição do calendário de 1842;
  - `generatePlan(ordem, { days })`: cada trilha distribuída pelos dias por partição ótima
    (`balancedPartition`, programação dinâmica), equilibrando versículos e sem cortar capítulos;
    trilhas com menos capítulos que dias partem os capítulos mais longos. Saída: `PlanDay[]` com
    leituras em OSIS, cada uma num livro (`Gen.1-Gen.3`, `Ps.119.1-Ps.119.88`). O plano é gerado
    ao começar e guardado junto com a inscrição (`GENERATOR_VERSION` registra como foi feito);
  - durações (`DURATION_PRESETS`: 30, 90, 100, 365, 730 dias de calendário) viram dias de leitura
    com `readingDaysInSpan` (só os dias da semana escolhidos);
  - calendário (`planStatus`): `keep` (datas fixas, dias atrasados) ou `shift` (o próximo não lido
    é o de hoje), dias da semana, pausas; `dueToday` é o que os lembretes consultam;
  - datas sempre como `LocalDate` (`AAAA-MM-DD`) no fuso da pessoa (`todayIn`), nunca `Date` com hora;
  - `computeStreak` (folga não quebra, hoje ainda não lido não quebra), `weekSummary`,
    `genreShares`, `parseManualDay` (plano manual em pt-BR), `formatReading`, `readingLinks`
    (um link por capítulo para biblia.euaggelion.com.br, Bíblia Livre ou Almeida 1911).
- Testes: `pnpm --filter @euaggelion/reading test` (cobertura de cada versículo uma vez em todas as
  ordens e durações, ordem cronológica preservada, calendário, sequência, estatísticas).

**App (`apps/planner`, fase 1):** id `planner` no registro (`/leiturabiblica`, `public`), porta 3002
(`pnpm dev:planner`). Testes: `pnpm --filter planner test` (camada de dados com `fake-indexeddb`).
- **Tudo no aparelho:** Dexie (`src/lib/db.ts`): `customPlans`, `enrollments` (com a cópia dos dias
  e o calendário), `checks` (uma por passagem lida), `sessions` (tempo), `timer` (o cronômetro em
  andamento) e `settings`. Ids UUID v7, `updatedAt`, exclusão lógica (`deletedAt`) e `syncedAt` já
  preparados para a sincronização da fase 2. Escritas só por `src/lib/store.ts`; leituras ao vivo
  por `useLiveQuery` (`src/lib/hooks.ts`); cálculos puros em `src/lib/derived.ts`.
- **Páginas estáticas** (SSG), renderizadas no client a partir do banco local. O detalhe de um plano é
  `/plano?id=…` (query, não caminho: o id só existe no aparelho). Formulários que usam a data de hoje
  ficam em `<ClientOnly>` (no HTML do build sairiam com a data do build).
- Telas: `/` Hoje (cartão do dia, cronômetro, chips, barras da semana), `/planos` (catálogo:
  `src/lib/catalog.ts`), `/planos/[slug]` (duração e calendário, prévia), `/planos/novo` (gerar por
  livros ou digitar os dias), `/meus-planos`, `/plano`, `/estatisticas` (gêneros), `/configuracoes`
  (versão dos links, início da semana, backup JSON, apagar tudo).
- **Calendário do plano** (`src/components/plan-calendar.tsx`): `Calendar` do shadcn (react-day-picker,
  `ptBR`), mês a mês, com um ponto por dia (lido, em parte, atrasado, a ler); clicar num dia abre a
  leitura num `Drawer` (vaul) com o `DayCard` (marcar, cronômetro, "Já li"). No `shift`, os dias não
  lidos aparecem nas datas previstas.
- **Cronômetro:** "Iniciar leitura" abre o texto e liga o cronômetro (guardado no banco: sobrevive a
  fechar a aba; pausa/descarte). "Concluí" grava o tempo sozinho e marca as passagens pendentes
  (`finishTimer`); só acima de 2 h abre o diálogo para conferir. "Já li" registra sem cronômetro
  (tempo opcional).
- **PWA:** `app/manifest.ts` e `public/sw.js` escrito à mão (sem Serwist). Na instalação o SW guarda
  as páginas e os arquivos que o HTML de cada uma carrega; navegação rede-primeiro, `/_next/static`
  cache-primeiro. Ao mudar a lista de páginas ou a estratégia, suba `VERSION` no `sw.js`.
  `navigator.storage.persist()` é pedido ao começar um plano (o Safari apaga após 7 dias sem uso).
- **basePath** por `PLANNER_BASE_PATH` (vazio no subdomínio; `/leiturabiblica` depois da migração).
  Os links para os outros apps usam `EUAGGELION_URL` (absolutos enquanto estiver no subdomínio).
- Pendentes: M'Cheyne (aparece como "em breve"), revisão da sequência cronológica, bônus da fase 4,
  levar a Carteira e os selos para `apps/wallet` (ver "Carteira").

**Conta e sincronização (fase 2):** a conta é opcional e só serve para sincronizar.
- **Entrar** (`/entrar`): link mágico **com criação de conta** (`POST /api/auth/link`,
  `shouldCreateUser: true`); o retorno é `/auth/callback` do próprio planner (PKCE: abrir o link no
  mesmo navegador). `POST /auth/signout` sai e mantém os dados no aparelho. O `/login` do site
  continua sem criar contas.
- **Sessão no subdomínio:** `EUAGGELION_COOKIE_DOMAIN` (`.euaggelion.com.br` nos três Workers) põe
  o cookie no domínio todo; `createSupabaseServerClient` e o proxy o usam. Vazio em dev (localhost
  compartilha cookies entre portas).
- **Servidor** (rotas do Worker, sessão por cookie, RLS): `GET /api/me` (nome, e-mail, id) e
  `POST /api/sync` (zod em `src/lib/sync-protocol.ts`, até 200 mudanças, checagem de `Origin`) →
  RPC `planner_sync`. O cliente admin (`SUPABASE_SECRET_KEY`) só aparece no cron (fase 3) e na
  apuração do dia (fase 4).
- **Aparelho** (`src/lib/sync.ts`, `AccountProvider`): envia os registros sem `syncedAt` e recebe o
  que mudou depois do cursor (`server_seq`). Vence a edição mais recente (`updatedAt`); exclusões
  são lógicas e viajam. Sincroniza ao abrir, ~1,5 s depois de cada mudança local (hooks do Dexie
  ignoram as gravações da própria sincronização), ao voltar a conexão/o foco e a cada 5 min. Ao
  entrar (ou trocar de conta) tudo o que está no aparelho volta para a fila e se junta à conta.
  Cronômetro e preferências não sincronizam. "Apagar tudo" com conta apaga em todos os aparelhos.

**Lembretes push (fase 3):** só com conta. É um aviso por dia em cada aparelho, no horário escolhido, e só
quando ainda há leitura devida hoje (`planStatus().dueToday`, a mesma regra da tela Hoje, calculada
sobre a cópia sincronizada).
- **Aparelho** (`src/lib/push.ts`, cartão em Configurações): pede a permissão, assina com a chave
  pública VAPID (`GET /api/push/key`) e grava a assinatura, o fuso e o horário pela conta
  (`/api/push/subscribe|status|unsubscribe|test`: sessão + RLS, checagem de `Origin`). No
  iPhone/iPad só funciona com o app instalado na Tela de Início. Sair da conta desliga os lembretes
  do aparelho. O `sw.js` mostra o aviso (`push`), abre o app (`notificationclick`) e regrava a
  assinatura renovada (`pushsubscriptionchange`).
- **Cron:** `worker.ts` é a entrada do Worker: o `fetch` do OpenNext mais o `scheduled`, disparado
  a cada 15 min (`triggers.crons`). O `scheduled` chama `POST /api/cron/run` dentro do próprio
  Worker, com `Authorization: Bearer CRON_SECRET`; a rota apura o dia de ontem (fase 4) e envia os
  lembretes. Para os lembretes, pede a `planner_due_reminders` as
  assinaturas cujo horário chegou (janela de 2 h, uma vez por dia local), lê os planos ativos e as
  leituras marcadas da conta (`planner_records`, com o cliente admin) e envia. Uma resposta 404/410
  apaga a assinatura; com 5 falhas seguidas, o envio para.
- **Web Push sem dependências** (`src/lib/server/web-push.ts`, WebCrypto): JWT VAPID ES256 e
  criptografia aes128gcm (RFC 8291). Os testes conferem byte a byte com o exemplo da RFC.
- Chaves: `pnpm --filter planner vapid:keys` gera `VAPID_PUBLIC_KEY` (vai em `vars`), mais
  `VAPID_PRIVATE_KEY` e `CRON_SECRET` (segredos). Trocar as chaves VAPID invalida as assinaturas.
- Plano gratuito da Cloudflare: 10 ms de CPU por invocação, inclusive no cron. Acompanhe
  "Exceeded CPU" na observabilidade; com muitas contas, use o plano pago ou divida os envios.

**Gamificação e compartilhamento (fase 4):** leptos (com conta), selos e compartilhamento (com ou sem
conta). Bônus e a política monetária do ecossistema ficam para depois.
- **Tokens** (`@euaggelion/tokens`): lepto (a unidade) · quadrante = 2 leptos · asse = 4 quadrantes ·
  denário = 16 asses · estáter = 4 denários · mina = 100 denários · talento = 6.000 denários
  (768.000 leptos). `formatAmount` escreve "2 denários, 13 asses e 1 lepto". O saldo é sempre em leptos.
- **Livro-razão** (schema `ledger`, fora da API, ver "Supabase"): o tesouro do Euaggelion emite leptos
  sob demanda até o teto de **1.000 talentos (768.000.000 leptos)**. Cada lepto é uma linha com número
  de série; cada transação e cada movimento ficam registrados e são imutáveis. Leptos devolvidos
  voltam ao tesouro e são pagos de novo antes de emitir novos. Transferência entre contas existe no
  banco (`ledger.transfer`), mas nenhum app a expõe ainda.
- **Regra do dia** (`src/lib/rewards.ts`, a mesma no aparelho e no servidor):
  - a leitura de hoje é o dia do plano marcado para hoje (`keep`) ou o próximo não lido (`shift`),
    visto do começo do dia; ler o dia de ontem hoje é leitura atrasada: não conta;
  - **pontuado** = todas as passagens da leitura de hoje marcadas hoje + o comentário de hoje ("O que
    Deus falou ao seu coração?", ao menos 10 caracteres). Rende **+1 lepto** (no máximo um por dia do
    calendário, com qualquer número de planos) e conta para os selos;
  - lida sem comentário: dia concluído, sem lepto e sem selo. O comentário só abre para a leitura de
    hoje, até a meia-noite;
  - dia de leitura sem leitura: **−1 lepto** (o saldo não fica negativo; folga, pausa e plano
    abandonado não contam). Quem tem saldo zero não é cobrado.
- **Apuração** (`src/lib/server/settlement.ts`, cliente admin, RPC `planner_settle_day`): a
  sincronização que traz leitura ou comentário apura **hoje** (pontuado/lida) e devolve
  `day: { outcome, balance }` (o aparelho avisa "+1 lepto"); o cron apura **ontem** de quem tem saldo
  (`planner_pending_days`) e cobra o dia sem leitura. O fuso é o do plano ativo editado por último.
  Um dia apurado só muda de `read` para `rewarded` (comentário escrito depois, no mesmo dia).
- **Comentários** (`reflection`, sincronizados como os outros registros, Dexie v2 `reflections`):
  diálogo ao concluir a leitura de hoje (`ReflectionPrompt`; "Agora não" vale para o dia) e bloco no
  cartão do dia (`ReflectionBlock`: escrever, editar, compartilhar). Só a pessoa vê.
- **Carteira** (`/carteira`, `GET /api/wallet`: `my_wallet` + `token_supply` + `planner_days`,
  sessão + RLS): saldo, extrato com os números de série, transparência do tesouro e as regras.
- **Selos** (`src/lib/badges.ts`, em Estatísticas): primeiro dia; sequências de 7/30/100/365 dias
  pontuados; 40 e 365 dias; plano concluído com todos os dias pontuados; NT, AT e Bíblia inteira lidos
  em dias pontuados; 10 e 100 horas cronometradas em dias pontuados. Calculados no aparelho.
- **Compartilhar** (`src/lib/share.ts`): cartão em PNG (canvas 1080×1350) do comentário ou do selo,
  pelo compartilhamento nativo; sem ele, baixa a imagem e copia o texto. Sem ranking e sem mostrar o
  saldo.
- **Leia comigo** (`src/lib/plan-link.ts`, `/planos/compartilhado#…`): o plano inteiro (dias e
  calendário) vai comprimido (`deflate-raw`, base64url) no fragmento da URL, que não chega ao
  servidor (~3 KB para um plano anual). Quem abre vê a prévia e começa no mesmo calendário (os dias
  passados ficam atrasados) ou hoje. Vale para planos do catálogo e personalizados.

## Carteira (`apps/wallet`, planejado)

Escopo registrado; o desenvolvimento fica para depois.
- App próprio do Euaggelion, separado da Leitura Bíblica e dos outros apps, com conta.
- **Só exibe e devolve**: as transações da conta (extrato, números de série), os selos e as
  conquistas de todo o ecossistema. Não decide regra nenhuma: quem paga, cobra e concede é o
  servidor de cada app, pelo livro-razão (`ledger`).
- Hoje a carteira é provisória dentro do planner (`/carteira`, `GET /api/wallet`) e os selos são
  calculados no aparelho (`src/lib/badges.ts`). Na migração, passam para o `apps/wallet`, e o planner
  passa a apontar para ele.

## Supabase

- **Auth:** e-mail/senha ou magic link. **Contas abertas com acesso granular** (`enable_signup =
  true`): qualquer pessoa cria conta pelo link mágico da Leitura Bíblica e usa as ferramentas
  públicas; ferramentas internas (Luther) exigem membership concedida à parte. O `/login` do site
  segue com `shouldCreateUser: false`; contas da equipe também podem ser criadas por convite
  (painel do Supabase ou `auth.admin.inviteUserByEmail` no servidor). No painel do projeto: ligue
  *Allow new users to sign up* e inclua `https://leiturabiblica.euaggelion.com.br/auth/callback` nas
  *Redirect URLs*. O convite pode trazer `app_metadata.apps`, por exemplo
  `{ "luther": "translator" }`.
- **Perfil global** (`profiles`) + **acesso por app** (`app_memberships`, ver "Aplicações, login
  único e autorização").
- **RLS em todas as tabelas.** As permissões do fluxo editorial são aplicadas no banco, não só na
  UI.
- O site lê versões publicadas pela view `published_translations` (leitura anônima, só colunas
  públicas; tabelas internas sem grant para `anon`).
- `supabase/config.toml` (CLI) vem com `enable_signup = true` e o callback do planner (porta 3002).
- Primeiro admin do Luther (SQL editor), depois de criar a conta:
  `insert into public.app_memberships (user_id, app, role) select id, 'luther', 'admin' from public.profiles where email = '...';`
  Depois disso, a equipe é gerenciada em `/luther/admin/users`.
- **E-mail de convite** (painel do Supabase → Authentication → Emails → *Invite user*): o link
  precisa passar pelo callback do servidor, que usa `token_hash` (o link padrão traz os tokens no
  `#fragmento`, que o servidor não lê). Use
  `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=invite&next=/luther` e inclua
  `EUAGGELION_URL/auth/callback` nas *Redirect URLs*. (O link mágico do `/login` não precisa
  disso: ele sai do cliente SSR com PKCE e volta com `?code=`.)
  O convidado entra pelo link e, nas próximas vezes, usa o link mágico do `/login` (ainda não há
  tela para definir senha).

### Migrations (`supabase/migrations`)

| Arquivo | Conteúdo |
|---|---|
| `…120000_types_and_helpers` | enums e `set_updated_at` |
| `…120100_profiles_and_auth` | `profiles`, `app_memberships`, trigger de `auth.users`, `private.luther_has_role` / `is_luther_admin` / `is_luther_member` |
| `…120200_content` | `authors`, `works`, `source_versions` / `source_segments` (imutáveis) |
| `…120300_translations` | `translations`, `translation_versions`, `segments`, `segment_revisions`, `stage_events` |
| `…120400_comments_and_notifications` | `comment_threads`, `comments`, `notifications` |
| `…120500_glossary` | `glossary_terms` |
| `…120600_workflow` | regras do fluxo editorial (triggers), RPCs e `translation_version_overview` |
| `…120700_public_site` | acesso anônimo ao que foi publicado + view `published_translations` |
| `…120800_segment_kind_attribute` | `segment_kind` ganha `attribute` (atributos traduzíveis) |
| `…120900_works_management` | `create_work` (obra + v1 do original, atômico); nova versão do original sincroniza título/descrição da obra |
| `…121000_version_contributors` | etapa em `segment_revisions`; `version_contributors()`; colaboradores congelados na publicação e expostos ao site |
| `…121100_luther_admin_guard` | trigger: o Luther nunca fica sem admin ativo (rebaixar/desativar/remover o último é recusado) |
| `20261223120000_planner_app` | `euaggelion_app` ganha `planner` (Leitura Bíblica, público) |
| `20261223130000_planner_sync` | `planner_records` (cópia dos registros do aparelho por conta, RLS só da própria conta, sem delete) e RPC `planner_sync` |
| `20261223140000_planner_push` | `planner_push_subscriptions` (assinaturas Web Push por aparelho: fuso, horário, último envio), RPCs `planner_push_subscribe` e `planner_due_reminders` (só `service_role`) |
| `20261224120000_ledger` | schema `ledger` (fora da API): tesouro, carteiras, leptos numerados, transações e movimentos imutáveis; `reward`/`charge`/`transfer` (só `service_role`); `my_wallet()` e `token_supply()` |
| `20261224130000_planner_rewards` | `planner_record_kind` ganha `reflection`; `planner_days` (resultado de cada dia por conta); RPCs `planner_settle_day` e `planner_pending_days` (só `service_role`) |

**Regras aplicadas no banco:**
- transições de etapa válidas e o papel exigido para cada uma;
- aprovação bloqueada por thread aberta na tradução;
- texto obrigatório para aprovar;
- segmento aprovado não aceita edição direta;
- versões publicadas ou arquivadas ficam congeladas;
- uma versão publicada e no máximo uma em andamento por tradução;
- o Luther sempre tem ao menos um admin ativo;
- livro-razão: leptos emitidos só até `ledger.max_supply()`; transações e movimentos imutáveis; um
  lepto só muda de carteira por movimento; saldo nunca negativo; o schema `ledger` não tem grants
  para `anon`/`authenticated`;
- o histórico (revisões e `stage_events`) é gravado por trigger;
- notificações de menção, resposta e thread resolvida (o envio por Mailgun lê `emailed_at is null`).

**RPCs** (o app chama via `supabase.rpc`):
- `create_work(author_id, type, slug, mdx, segments, frontmatter, date_text?, date_precision?, source?, credits?)`:
  cria a obra (rascunho) e a v1 do original numa transação;
- `create_source_version(work_id, mdx, segments jsonb, frontmatter?, notes?)`: o app segmenta o MDX
  e envia os segmentos;
- `create_translation_version(work_id, language, mode 'copy'|'blank', source_version_id?)`;
- `planner_sync(changes jsonb, since bigint, limit?)`: Leitura Bíblica; grava as mudanças (vence o
  `updated_at` mais recente) e devolve `{ acks, records, cursor, more }` (security invoker, lock por conta);
- `planner_push_subscribe(endpoint, p256dh, auth, time_zone?, remind_at?, enabled?, user_agent?, replaces?)`:
  grava a assinatura deste aparelho; o endpoint passa para a conta da sessão (mesmo navegador);
- `planner_due_reminders(now?, limit?)`: só `service_role` (cron); assinaturas devidas com a data local;
- `planner_settle_day(user, local_date, time_zone, status commented|read|missed|rest, metadata?)`: só
  `service_role`; grava o dia em `planner_days` e paga (`ledger.reward`) ou cobra (`ledger.charge`),
  com referência única por conta e data (não paga duas vezes); devolve `{ outcome, changed, balance }`;
- `planner_pending_days(now?, limit?)`: só `service_role` (cron); contas com saldo e o dia de ontem
  (no fuso do plano) ainda sem resultado;
- `my_wallet(limit?, before?)` (sessão): saldo e extrato da própria carteira, com os números de série;
  `token_supply()` (público): teto, emitidos, tesouro, em circulação;
- `apply_ai_translation(segment_id, text, model, tokens?)`: grava a revisão com origem `ai`;
- `version_contributors(version_id)`: tradutores e revisores da versão (nome, papéis, contagens);
- `publish_translation_version(version_id, mdx)`: o app reconstrói o MDX e o envia; congela os
  colaboradores.

**Testes:** `pnpm --filter @euaggelion/db test:db` aplica as migrations num Postgres em memória
(PGlite, com stub de `auth` e dos papéis do Supabase) e verifica RLS e regras. Rode sempre que
alterar o schema. Tipos TypeScript (`packages/db/src/database.types.ts`, importados de
`@euaggelion/db/types`): `pnpm --filter @euaggelion/db gen:types`, com o Supabase local rodando.
Regere sempre que mudar o schema. Os clientes de `@euaggelion/auth/server` já são tipados.

### Schema

```
profiles              id (=auth.users.id), name, email
app_memberships       user_id, app (euaggelion_app), role, active, granted_by   PK(user_id, app)
authors               id, name, slug, bio, era
works                 id, author_id, type, slug, date_text, date_precision, source, credits, status
source_versions       id, work_id, version, mdx, frontmatter
source_segments       id, source_version_id, position, kind, text, ast_path
translations          id, work_id, language, published_version_id   UNIQUE(work_id, language)
translation_versions  id, translation_id, version, source_version_id, based_on_version_id,
                      status, credits, translator_id, reviewer_id, mdx (publicado),
                      contributors (congelado na publicação), created_by, published_at
segments              id, translation_version_id, source_segment_id, text, stage, updated_by
segment_revisions     id, segment_id, text, origin, model, tokens, author_id, stage
comment_threads       id, translation_version_id, segment_id, side (source|target), quote,
                      prefix, suffix, start_offset, end_offset, detached, status (open|resolved),
                      created_by, resolved_by, resolved_at
comments              id, thread_id, author_id, body, mentions[], created_at, edited_at
notifications         id, user_id, kind (mention|reply|thread_resolved), actor_id, thread_id,
                      comment_id, read_at, emailed_at
glossary_terms        id, language, source_term, target_term, notes
planner_records       user_id, kind (custom_plan|enrollment|check|session|reflection), id, data jsonb, updated_at,
                      deleted_at, server_seq, server_updated_at   PK(user_id, kind, id)
planner_push_subscriptions id, user_id, endpoint (unique), p256dh, auth, time_zone, remind_at,
                      enabled, user_agent, last_sent_on, failures
planner_days          user_id, local_date, time_zone, outcome (rewarded|read|charged|missed|rest|
                      treasury_empty), transaction_id   PK(user_id, local_date)
ledger.wallets        id, kind (treasury|user), user_id (unique)   um único tesouro
ledger.tokens         id (identity = número de série), wallet_id, minted_in, minted_at   um lepto por linha
ledger.transactions   id, kind (mint|reward|charge|transfer), from_wallet, to_wallet, amount, app,
                      reason (app.acao), reference (unique), metadata, created_at   imutável
ledger.movements      transaction_id, token_id   PK(transaction_id, token_id), imutável
stage_events          id, segment_id, from_stage, to_stage, actor_id
```

## Rotas do Luther

Os caminhos abaixo são relativos ao `basePath` `/luther`. O `/login` é o da zona principal.

```
/                                          Dashboard: minhas tarefas
/authors, /authors/[slug]
/works, /works/new                         Lista (busca, filtros, paginação) · importar .mdx com pré-visualização
/works/[workId]                            Metadados, traduções por idioma (progresso), versões do original
/works/[workId]/source/new                 Nova versão do original (admin)
/works/[workId]/source/[version]           Segmentos e MDX de uma versão do original
/works/[workId]/[lang]                     Versões da tradução
/works/[workId]/[lang]/v/[version]         Editor lado a lado (fonte | tradução | comentários)
/works/[workId]/[lang]/v/[version]/review
/works/[workId]/[lang]/v/[version]/preview
/works/[workId]/[lang]/compare?a=&b=       Diff entre versões
/glossary
/admin/users                               Equipe do Luther (só admin; 404 para os demais)
/settings

POST /api/translate                        Segmento(s) → DeepSeek (SSE)
GET  /api/translations/[id]/export         Reconstrução do .mdx
```

O CRUD usa Server Actions. Route handlers ficam só para streaming, upload e exportação.

Convenções do app (etapa 4):
- **Leituras** em `src/lib/data/*` (`server-only`), com o cliente da sessão: a RLS se aplica.
  - O PostgREST devolve no máximo 1000 linhas: listas grandes paginam com `.range()`.
- **Server Actions** em `actions.ts` de cada rota.
  - Cada uma chama `requireLuther(roles)` e valida a entrada com zod.
  - Devolvem `ActionState` (`error`, `fieldErrors`, `success`); erros do Postgres passam por
    `databaseErrorMessage`.
- A visibilidade de botões usa `getLutherPermissions()`, que dá booleanos calculados no servidor
  (`canManageCatalog`, `canStartTranslation`, `canManageTeam`).
- **Formulários** usam `useFormAction` (`src/lib/use-form-action.ts`), não `<form action>`
  direto: o React 19 limparia os campos quando o servidor recusa os dados.
- **Páginas:** o shell fica fora e os dados num componente async dentro de `<Suspense>` (streaming;
  é o que o Cache Components exige, se for religado).
  - Ids da URL passam por `isUuid` antes de ir ao banco.
  - Links internos usam `next/link` (respeitam o basePath); `BreadcrumbLink` vai com `asChild`.

**Equipe (`/admin/users`):**
- A leitura (`src/lib/data/team.ts`) e as ações usam `createSupabaseAdminClient()` porque
  `app_memberships` não é exposta à API; por isso a página confere `role === "admin"` (senão
  `notFound()`) e cada ação chama `requireLuther(["admin"])` antes de tocar no banco.
- **Convidar:** se o e-mail já tem conta no Euaggelion, só cria/reativa a membership; senão,
  `auth.admin.inviteUserByEmail` (com `name` no `user_metadata` e retorno para `/luther`) e a
  membership com `granted_by`.
- **Editar** nome e papel; **desativar/reativar** (`active`, sem apagar histórico nem créditos);
  **reenviar convite** para quem foi convidado e nunca entrou (`invited_at` sem `last_sign_in_at`).
- Ninguém muda o próprio papel nem desativa a própria conta (checado na ação); o banco garante o
  último admin.

## Deploy (Cloudflare Workers)

Cada app é um Worker, gerado pelo adaptador OpenNext (`@opennextjs/cloudflare` 1.20 + `wrangler`).
Arquivos por app: `wrangler.jsonc` (nome, rotas, variáveis), `open-next.config.ts` (cache) e os
scripts `cf:build`, `cf:preview` (roda o Worker localmente no `workerd`), `cf:deploy` e `cf:typegen`.

**Rotas** (zona `euaggelion.com.br`, que precisa estar na Cloudflare com o DNS do domínio
"proxied"; sem servidor de origem, um registro `AAAA @ 100::` proxied basta):

| Worker | Rotas | Observação |
|---|---|---|
| `euaggelion-site` | `euaggelion.com.br/*` | zona principal |
| `euaggelion-luther` | `euaggelion.com.br/luther`, `euaggelion.com.br/luther/*` | a mais específica vence |
| `euaggelion-planner` | custom domain `leiturabiblica.euaggelion.com.br` | `PLANNER_BASE_PATH` vazio; na migração, rotas `/leiturabiblica*` e build com o basePath |

`workers_dev` e `preview_urls` ficam desligados: os Workers só respondem pelo domínio.

**Luther fora do ar:** não publique o Worker do Luther e deixe `EUAGGELION_HIDDEN_APPS=luther` no
site (o app some do trilho e da home; `/luther` dá 404 no site). Para lançar:
`pnpm --filter luther cf:deploy` e remova `luther` da variável.

**Variáveis:**
- **No build** (`cf:build` lê do ambiente): `NEXT_PUBLIC_SUPABASE_URL`,
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (embutidas no código) e `EUAGGELION_URL` (o Luther a usa no
  `next.config`). `LUTHER_ORIGIN` fica **vazia** em produção.
- **Em tempo de execução** (`vars` do `wrangler.jsonc`): `EUAGGELION_URL`, `EUAGGELION_HIDDEN_APPS`,
  `EUAGGELION_COOKIE_DOMAIN` (`.euaggelion.com.br`, igual em todos os Workers).
- **Segredos** (em cada `apps/<app>`): `pnpm exec wrangler secret put SUPABASE_SECRET_KEY` (depois,
  `DEEPSEEK_API_KEY`, `MAILGUN_API_KEY`…). Localmente, `.dev.vars` (ver `.dev.vars.example`).
  No planner: `SUPABASE_SECRET_KEY`, `VAPID_PRIVATE_KEY` e `CRON_SECRET`; `VAPID_PUBLIC_KEY`,
  `VAPID_SUBJECT` e `PLANNER_URL` ficam em `vars`.
- `@euaggelion/auth` lê as `NEXT_PUBLIC_SUPABASE_*` por referência literal, para o Next as embutir
  no build: no Worker elas não existem em tempo de execução.
- Para testar o cron localmente: `pnpm cf:build` e `pnpm exec wrangler dev --test-scheduled`;
  depois, `curl "localhost:8787/__scheduled?cron=*/15+*+*+*+*"`.

**Como publicar:** `pnpm --filter site cf:deploy` (com `wrangler login`, ou `CLOUDFLARE_API_TOKEN`
e `CLOUDFLARE_ACCOUNT_ID`), ou pelo **Workers Builds** (painel → Worker → Settings → Build:
repositório, branch `main`, diretório raiz `apps/site`, build `pnpm cf:build`, deploy
`pnpm exec opennextjs-cloudflare deploy`, variáveis de build acima).

**Limitações e decisões (validadas com os e2e rodando nos Workers):**
- **Cache Components desligado** (`cacheComponents`/`partialPrefetching`): com o OpenNext 1.20, as
  páginas com renderização parcial travam no `workerd` ("Worker's code had hung"). As páginas
  renderizam sob demanda. Para testar de novo: `NEXT_CACHE_COMPONENTS=1 pnpm cf:preview`.
- `proxy.ts` em Node é "experimental" no OpenNext; funciona nos testes (sessão, redirecionamentos).
- `keep_names: false` no wrangler: sem isso, scripts que o Next embute na página (next-themes)
  quebram com `__name is not defined`.
- `global_fetch_strictly_public`: o Worker só faz `fetch` para a internet pública (Supabase,
  DeepSeek, Mailgun).
- Cache incremental só de leitura (Workers Static Assets): não há ISR/revalidação. Quando as páginas
  públicas das traduções precisarem, troque por R2 + tag cache em `open-next.config.ts`.
- Tamanho (gzip): site ~1,5 MiB, Luther ~1,9 MiB; o plano gratuito aceita até 3 MiB por Worker.

## Roadmap

1. ~~Setup do monorepo + shadcn + UI compartilhada (shell e layout do editor)~~
2. ~~Schema e RLS (migrations + testes); login único, multi-zones e autorização no servidor;
   `/admin/users` (equipe)~~
3. ~~Parser/segmentador MDX, com testes~~
4. ~~CRUD de obras + importação (incluindo o acervo de `content/`)~~
5. Editor + DeepSeek
6. Fluxo de etapas + comentários
7. Versionamento, publicação e exportação

## graphify (grafo de conhecimento do código)

O [graphify](https://github.com/safishamsi/graphify) indexa o código (TS/TSX, SQL das migrations,
configs) num grafo consultável em `graphify-out/`. O grafo é feito localmente com tree-sitter,
sem LLM e sem chave de API.

- **Instalação (uma vez por máquina):** `uv tool install "graphifyy[sql]"` (ou `pipx install
  "graphifyy[sql]"`; o pacote PyPI tem dois "y"; o extra `sql` indexa as migrations).
- **Gerar/atualizar o grafo:** `pnpm graph` (= `graphify update .`, segundos). `graphify-out/` não
  vai para o git; cada um gera o seu. Opcional: `graphify hook install` atualiza após commit/checkout.
- **Fora do grafo** (`.graphifyignore`): `content/` (acervo, texto e não código) e artefatos gerados.
- Projeto: skill em `.claude/skills/graphify/` (`/graphify`) e hooks `PreToolUse` em
  `.claude/settings.json` que lembram de consultar o grafo antes de buscas e leituras (só aviso,
  sem bloqueio). Sem o `graphify` instalado, os hooks dão erro não bloqueante.

Regras:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- O grafo casa termos com nomes de símbolos e arquivos (em inglês): pergunte com identificadores (`version_contributors`, `getVersionContributors`), não com frases em português.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `pnpm graph` (`graphify update .`) to keep the graph current (AST-only, no API cost).
