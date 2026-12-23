"use client"

import { useEffect } from "react"

import { BASE_PATH } from "@/lib/links"

/** Registra o service worker (offline). */
export function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/`, updateViaCache: "none" }).catch(() => {})
    }
  }, [])
  return null
}
