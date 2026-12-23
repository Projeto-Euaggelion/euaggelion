import type { Metadata } from "next"

import { PageBody, PageHeader } from "@/components/page-header"
import { StatsView } from "@/components/stats-view"

export const metadata: Metadata = { title: "Estatísticas" }

export default function StatsPage() {
  return (
    <>
      <PageHeader title="Estatísticas" />
      <PageBody>
        <StatsView />
      </PageBody>
    </>
  )
}
