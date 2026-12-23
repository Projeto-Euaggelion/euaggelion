"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { PlusIcon } from "lucide-react"

import { Button } from "@euaggelion/ui/components/button"
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
} from "@euaggelion/ui/components/sidebar"
import { cn } from "@euaggelion/ui/lib/utils"
import { AppShell } from "@euaggelion/ui/shell/app-shell"
import type { EuaggelionAppId } from "@euaggelion/ui/shell/apps"

import { AccountProvider, useAccount } from "@/components/account-provider"
import { ReflectionPrompt } from "@/components/reflection"
import { TimerBar } from "@/components/timer-bar"
import { BASE_PATH } from "@/lib/links"
import { isNavActive, PLANNER_NAV } from "./nav"

/**
 * Shell da Leitura Bíblica: o shell comum do Euaggelion, sem conta (fase 1: os dados ficam no
 * aparelho), com a navegação na sidebar (desktop) e numa barra inferior (celular).
 */
export function PlannerShell(props: {
  apps: EuaggelionAppId[]
  links: Partial<Record<EuaggelionAppId, string>>
  homeHref: string
  children: React.ReactNode
}) {
  return (
    <AccountProvider>
      <ShellWithAccount {...props} />
      <ReflectionPrompt />
    </AccountProvider>
  )
}

function ShellWithAccount({
  apps,
  links,
  homeHref,
  children,
}: {
  apps: EuaggelionAppId[]
  links: Partial<Record<EuaggelionAppId, string>>
  homeHref: string
  children: React.ReactNode
}) {
  const { account } = useAccount()
  return (
    <AppShell
      currentApp="planner"
      sidebar={<PlannerSidebar />}
      user={account ? { name: account.name, email: account.email } : null}
      signInHref={`${BASE_PATH}/entrar`}
      apps={apps}
      links={links}
      homeHref={homeHref}
    >
      <div className="flex min-h-svh flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        {children}
        <TimerBar />
      </div>
      <BottomNav />
    </AppShell>
  )
}

function PlannerSidebar() {
  const pathname = usePathname()
  return (
    <>
      <SidebarHeader className="gap-3 p-4">
        <div>
          <div className="text-base font-semibold">Leitura Bíblica</div>
          <div className="text-xs text-muted-foreground">Planos de leitura</div>
        </div>
        <Button className="w-full" asChild>
          <Link href="/planos">
            <PlusIcon /> Começar um plano
          </Link>
        </Button>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            {PLANNER_NAV.map((item) => (
              <SidebarMenuItem key={item.href}>
                <SidebarMenuButton asChild isActive={isNavActive(item, pathname)}>
                  <Link href={item.href}>
                    <item.icon />
                    <span>{item.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4 text-xs text-muted-foreground">
        <SyncNote />
      </SidebarFooter>
    </>
  )
}

function SyncNote() {
  const { account, status } = useAccount()
  if (account === undefined) return null
  if (!account) {
    return (
      <p>
        Seus planos ficam neste aparelho.{" "}
        <Link href="/entrar" className="text-primary hover:underline">
          Entre
        </Link>{" "}
        para sincronizar com outros aparelhos.
      </p>
    )
  }
  const label = {
    idle: "Sincronizado",
    syncing: "Sincronizando…",
    error: "Falha ao sincronizar",
    offline: "Offline: sincroniza ao voltar",
  }[status]
  return (
    <p className="flex items-center gap-2">
      <span
        className={cn(
          "size-1.5 rounded-full",
          status === "idle" ? "bg-emerald-500" : status === "syncing" ? "animate-pulse bg-primary" : "bg-amber-500",
        )}
      />
      {label}
    </p>
  )
}

function BottomNav() {
  const pathname = usePathname()
  const items = PLANNER_NAV.slice(0, 4)
  return (
    <nav
      aria-label="Navegação"
      className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="grid grid-cols-4">
        {items.map((item) => {
          const active = isNavActive(item, pathname)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-1 text-[0.7rem] text-muted-foreground",
                  active && "text-primary",
                )}
              >
                <item.icon className="size-5" />
                {item.title}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
