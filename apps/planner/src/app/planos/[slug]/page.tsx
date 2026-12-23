import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@euaggelion/ui/components/breadcrumb"

import { ClientOnly } from "@/components/client-only"
import { PageBody, PageHeader } from "@/components/page-header"
import { StartPlanForm } from "@/components/start-plan-form"
import { CATALOG, getCatalogPlan } from "@/lib/catalog"

export const dynamicParams = false

export function generateStaticParams() {
  return CATALOG.map((plan) => ({ slug: plan.slug }))
}

export async function generateMetadata({ params }: PageProps<"/planos/[slug]">): Promise<Metadata> {
  const plan = getCatalogPlan((await params).slug)
  return { title: plan?.title, description: plan?.summary }
}

export default async function CatalogPlanPage({ params }: PageProps<"/planos/[slug]">) {
  const plan = getCatalogPlan((await params).slug)
  if (!plan) notFound()
  return (
    <>
      <PageHeader
        title={
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link href="/planos">Planos</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{plan.title}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      />
      <PageBody className="grid max-w-3xl gap-6">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{plan.title}</h2>
          <p className="mt-2 text-muted-foreground">{plan.description}</p>
        </div>
        {plan.soon ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">{plan.soon}</p>
        ) : (
          <ClientOnly>
            <StartPlanForm plan={plan} />
          </ClientOnly>
        )}
      </PageBody>
    </>
  )
}
