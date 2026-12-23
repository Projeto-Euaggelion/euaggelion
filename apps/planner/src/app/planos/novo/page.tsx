import type { Metadata } from "next"
import Link from "next/link"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@euaggelion/ui/components/breadcrumb"

import { CustomPlanForm } from "@/components/custom-plan-form"
import { ClientOnly } from "@/components/client-only"
import { PageBody, PageHeader } from "@/components/page-header"

export const metadata: Metadata = { title: "Plano personalizado" }

export default function NewPlanPage() {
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
                <BreadcrumbPage>Personalizado</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      />
      <PageBody className="grid max-w-3xl gap-6">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Plano personalizado</h2>
          <p className="mt-2 text-muted-foreground">Escolha os livros e o prazo, ou digite as passagens de cada dia.</p>
        </div>
        <ClientOnly>
          <CustomPlanForm />
        </ClientOnly>
      </PageBody>
    </>
  )
}
