import type { Metadata } from "next"

import { MyPlansView } from "@/components/my-plans-view"
import { PageBody, PageHeader } from "@/components/page-header"

export const metadata: Metadata = { title: "Meus planos" }

export default function MyPlansPage() {
  return (
    <>
      <PageHeader title="Meus planos" />
      <PageBody>
        <MyPlansView />
      </PageBody>
    </>
  )
}
