"use client"

import { Skeleton } from "@euaggelion/ui/components/skeleton"

import { useIsClient } from "@/lib/hooks"

/**
 * Renderiza só no navegador. Para formulários que dependem do aparelho (a data de hoje no fuso da
 * pessoa): no HTML estático do build eles sairiam com a data do build.
 */
export function ClientOnly({ children, fallback }: { children: React.ReactNode; fallback?: React.ReactNode }) {
  return useIsClient() ? children : (fallback ?? <Skeleton className="h-96" />)
}
