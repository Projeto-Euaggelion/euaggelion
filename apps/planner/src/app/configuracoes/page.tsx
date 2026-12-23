import type { Metadata } from "next"

import { PageBody, PageHeader } from "@/components/page-header"
import { SettingsView } from "@/components/settings-view"

export const metadata: Metadata = { title: "Configurações" }

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Configurações" />
      <PageBody className="max-w-3xl">
        <SettingsView />
      </PageBody>
    </>
  )
}
