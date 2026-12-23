import {
  BarChart3Icon,
  CalendarDaysIcon,
  CoinsIcon,
  HouseIcon,
  LibraryBigIcon,
  SettingsIcon,
  type LucideIcon,
} from "lucide-react"

export interface NavItem {
  title: string
  href: string
  icon: LucideIcon
  exact?: boolean
  /** Rotas que também acendem o item. */
  also?: string[]
}

export const PLANNER_NAV: NavItem[] = [
  { title: "Hoje", href: "/", icon: HouseIcon, exact: true },
  { title: "Meus planos", href: "/meus-planos", icon: CalendarDaysIcon, also: ["/plano"] },
  { title: "Planos", href: "/planos", icon: LibraryBigIcon },
  { title: "Estatísticas", href: "/estatisticas", icon: BarChart3Icon },
  { title: "Carteira", href: "/carteira", icon: CoinsIcon },
  { title: "Configurações", href: "/configuracoes", icon: SettingsIcon },
]

export function isNavActive(item: NavItem, pathname: string): boolean {
  const matches = (href: string) => pathname === href || pathname.startsWith(`${href}/`)
  if (item.exact) return pathname === item.href
  return matches(item.href) || (item.also ?? []).some(matches)
}
