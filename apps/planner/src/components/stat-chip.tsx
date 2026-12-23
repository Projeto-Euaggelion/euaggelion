import type { LucideIcon } from "lucide-react"

/** Indicador compacto ("38 min hoje", "4 sessões"). */
export function StatChip({ icon: Icon, value, label }: { icon: LucideIcon; value: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3">
      <Icon className="size-5 text-primary" />
      <div className="leading-tight">
        <div className="font-semibold tabular-nums">{value}</div>
        <div className="text-xs text-muted-foreground">{label}</div>
      </div>
    </div>
  )
}
