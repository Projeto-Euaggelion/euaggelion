import type { Metadata } from "next"
import { Suspense } from "react"

import { ClientOnly } from "@/components/client-only"
import { PageBody, PageHeader } from "@/components/page-header"
import { SignInForm } from "@/components/sign-in-form"

export const metadata: Metadata = { title: "Entrar" }

export default function SignInPage() {
  return (
    <>
      <PageHeader title="Entrar" />
      <PageBody className="max-w-md">
        <Suspense>
          <ClientOnly>
            <SignInForm />
          </ClientOnly>
        </Suspense>
      </PageBody>
    </>
  )
}
