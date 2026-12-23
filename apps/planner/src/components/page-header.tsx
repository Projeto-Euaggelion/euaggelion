import Link from "next/link"
import { SettingsIcon } from "lucide-react"

import { Button } from "@euaggelion/ui/components/button"
import { AppHeader } from "@euaggelion/ui/shell/app-header"

/** Cabeçalho das telas: título + ações (no celular, atalho para Configurações). */
export function PageHeader({ title, actions }: { title: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <AppHeader
      actions={
        <>
          {actions}
          <Button variant="ghost" size="icon" className="md:hidden" asChild>
            <Link href="/configuracoes" aria-label="Configurações">
              <SettingsIcon />
            </Link>
          </Button>
        </>
      }
    >
      <h1 className="truncate text-sm font-medium">{title}</h1>
    </AppHeader>
  )
}

export function PageBody({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <main className={`mx-auto w-full max-w-5xl flex-1 px-4 py-6 md:px-6 ${className}`}>{children}</main>
}
