"use client"

import { useEffect } from "react"
import { hydrateStore } from "@/lib/store"

/** Loads persisted demo data after the first render so SSR and hydration match. */
export function StoreHydrator() {
  useEffect(() => {
    hydrateStore()
  }, [])
  return null
}
