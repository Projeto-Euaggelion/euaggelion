import type { Metadata } from "next"
import { Suspense } from "react"

import { Skeleton } from "@euaggelion/ui/components/skeleton"

import { PageBody, PageHeader } from "@/components/page-header"
import { PlanDetail } from "@/components/plan-detail"

export const metadata: Metadata = { title: "Plano" }

// O id vem na query (`/plano?id=…`), não no caminho: os planos existem só no aparelho, e a página
// precisa ser estática para funcionar offline.
export default function PlanPage() {
  return (
    <>
      <PageHeader title="Plano" />
      <PageBody>
        <Suspense fallback={<Skeleton className="h-64" />}>
          <PlanDetail />
        </Suspense>
      </PageBody>
    </>
  )
}
