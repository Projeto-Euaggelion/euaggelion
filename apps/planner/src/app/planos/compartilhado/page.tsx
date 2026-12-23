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

import { ClientOnly } from "@/components/client-only"
import { PageBody, PageHeader } from "@/components/page-header"
import { SharedPlanView } from "@/components/shared-plan-view"

export const metadata: Metadata = { title: "Leia comigo", description: "Um plano de leitura bíblica compartilhado com você." }

export default function SharedPlanPage() {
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
                <BreadcrumbPage>Leia comigo</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        }
      />
      <PageBody className="grid max-w-3xl gap-6">
        <ClientOnly>
          <SharedPlanView />
        </ClientOnly>
      </PageBody>
    </>
  )
}
