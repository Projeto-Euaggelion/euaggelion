import type { Metadata } from "next"
import Link from "next/link"
import { ChevronRightIcon, PencilRulerIcon } from "lucide-react"

import { Badge } from "@euaggelion/ui/components/badge"

import { PageBody, PageHeader } from "@/components/page-header"
import { CATALOG } from "@/lib/catalog"

export const metadata: Metadata = { title: "Planos" }

export default function CatalogPage() {
  return (
    <>
      <PageHeader title="Planos" />
      <PageBody className="grid gap-6">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Escolha um plano</h2>
          <p className="mt-1 text-muted-foreground">
            Primeiro a ordem de leitura; a duração (30, 90 ou 100 dias, 1 ou 2 anos) você escolhe em seguida.
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {CATALOG.map((plan) => (
            <li key={plan.slug}>
              <Link
                href={`/planos/${plan.slug}`}
                className="group flex h-full items-start gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {plan.title}
                    {plan.soon && <Badge variant="secondary">Em breve</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{plan.summary}</p>
                </div>
                <ChevronRightIcon className="mt-0.5 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/planos/novo"
              className="group flex h-full items-start gap-3 rounded-xl border border-dashed p-4 transition-colors hover:border-primary/40"
            >
              <PencilRulerIcon className="mt-0.5 size-5 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="font-medium">Plano personalizado</div>
                <p className="mt-1 text-sm text-muted-foreground">Escolha os livros e o prazo, ou digite as passagens de cada dia.</p>
              </div>
              <ChevronRightIcon className="mt-0.5 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        </ul>
      </PageBody>
    </>
  )
}
