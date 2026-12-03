"use client"

import { useSyncExternalStore } from "react"

/** Colour scheme preference (SRS §6.2 usability). "system" follows the OS setting. */
export type ThemePref = "light" | "dark" | "system"

const KEY = "erp.theme"
const QUERY = "(prefers-color-scheme: dark)"
const EVENT = "erp-theme"

/** Runs inline in <head> before first paint so the page never flashes the wrong theme.
 * Printing always uses the light theme (Mushak 6.3 invoices, challans, bank files). */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("${QUERY}").matches);var e=document.documentElement;e.classList.toggle("dark",d);e.style.colorScheme=d?"dark":"light";addEventListener("beforeprint",function(){e.dataset.printDark=e.classList.contains("dark")?"1":"";e.classList.remove("dark")});addEventListener("afterprint",function(){if(e.dataset.printDark)e.classList.add("dark")})}catch(_){}})()`

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === "light" || v === "dark" ? v : "system"
  } catch {
    return "system"
  }
}

function resolve(pref: ThemePref): "light" | "dark" {
  return pref === "system" ? (matchMedia(QUERY).matches ? "dark" : "light") : pref
}

function apply(pref: ThemePref) {
  const dark = resolve(pref) === "dark"
  const el = document.documentElement
  el.classList.toggle("dark", dark)
  el.style.colorScheme = dark ? "dark" : "light"
}

export function setTheme(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {}
  apply(pref)
  window.dispatchEvent(new Event(EVENT))
}

function subscribe(cb: () => void) {
  const mql = matchMedia(QUERY)
  const onSystem = () => {
    if (readPref() === "system") apply("system")
    cb()
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      apply(readPref())
      cb()
    }
  }
  mql.addEventListener("change", onSystem)
  window.addEventListener("storage", onStorage) // keep other tabs in sync
  window.addEventListener(EVENT, cb)
  return () => {
    mql.removeEventListener("change", onSystem)
    window.removeEventListener("storage", onStorage)
    window.removeEventListener(EVENT, cb)
  }
}

/** The saved preference and the theme actually shown. */
export function useTheme() {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref)
  const resolved = useSyncExternalStore(subscribe, () => resolve(readPref()), () => "light" as const)
  return { pref, resolved }
}
