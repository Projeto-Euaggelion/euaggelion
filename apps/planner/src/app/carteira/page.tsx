import type { Metadata } from "next"

import { PageBody, PageHeader } from "@/components/page-header"
import { WalletView } from "@/components/wallet-view"

export const metadata: Metadata = { title: "Carteira" }

export default function WalletPage() {
  return (
    <>
      <PageHeader title="Carteira" />
      <PageBody className="max-w-3xl">
        <WalletView />
      </PageBody>
    </>
  )
}
