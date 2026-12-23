import { PageBody, PageHeader } from "@/components/page-header"
import { TodayView } from "@/components/today-view"

export default function TodayPage() {
  return (
    <>
      <PageHeader title="Hoje" />
      <PageBody>
        <TodayView />
      </PageBody>
    </>
  )
}
