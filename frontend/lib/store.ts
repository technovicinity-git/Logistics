"use client"

/* Demo data store.
 *
 * Stands in for the DRF API until the backend exists: collections start from
 * the generated JSON, every mutation writes an append-only audit event
 * (DATA-006), and changes persist in this browser so a demo walkthrough
 * (approve, finalize, close…) survives reloads. Reset from the user menu.
 *
 * No credentials are ever stored here (SRS §2.3): only demo business data and
 * UI preferences. */
import { useSyncExternalStore } from "react"
import { seedDB, DEMO_NOW, type DB } from "./seed"
import type { AuditEvent } from "./types"
import type { NumberMode } from "./format"

// Keyed to the dataset so regenerated demo JSON never mixes with stale browser state
const KEY = `logistics-erp-demo-db-${seedDB.users[0].id.slice(0, 8)}-${seedDB.jobs.length}`
const PREFS_KEY = "logistics-erp-prefs-v1"

let state: DB = seedDB
let hydrated = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Load persisted state once, after hydration (keeps SSR and first client render identical). */
export function hydrateStore() {
  if (hydrated || typeof window === "undefined") return
  hydrated = true
  try {
    const raw = window.localStorage.getItem(KEY)
    if (raw) {
      state = { ...seedDB, ...(JSON.parse(raw) as Partial<DB>) }
      emit()
    }
  } catch {
    /* corrupted demo state: fall back to seed */
  }
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (raw) {
      prefs = { ...prefs, ...JSON.parse(raw) }
      emitPrefs()
    }
  } catch {}
}

function persist() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* quota exceeded: keep in memory */
  }
}

export function useDB(): DB {
  return useSyncExternalStore(subscribe, () => state, () => seedDB)
}
export const getDB = () => state

let seq = 0
const newId = () => {
  seq++
  const r = Math.random().toString(16).slice(2, 14).padEnd(12, "0")
  return `${Date.now().toString(16).slice(-8)}-${(seq % 65535).toString(16).padStart(4, "0")}-4${r.slice(0, 3)}-a${r.slice(3, 6)}-${r.slice(0, 12)}`
}
export { newId }

/** Demo clock: pinned baseline + time spent in this browser session. */
const sessionStart = typeof window !== "undefined" ? Date.now() : 0
export const nowISO = () => new Date(DEMO_NOW.getTime() + (typeof window !== "undefined" ? Date.now() - sessionStart : 0)).toISOString()

export interface AuditInput {
  actor_id: string
  action: string
  entity: string
  entity_ref: string
  before?: unknown
  after?: unknown
  reason_code?: string | null
  /** Client idempotency key (offline replays); defaults to a fresh request id. */
  correlation_id?: string
}

/** Apply a mutation to a copy of the DB and append an immutable audit record. */
export function mutate(recipe: (draft: DB) => void, audit?: AuditInput) {
  const draft = structuredClone(state) as DB
  recipe(draft)
  if (audit) {
    const ev: AuditEvent = {
      id: newId(),
      at: nowISO(),
      actor_id: audit.actor_id,
      delegator_id: null,
      action: audit.action,
      entity: audit.entity,
      entity_ref: audit.entity_ref,
      ip_address: "10.20.1.100",
      correlation_id: audit.correlation_id ?? `req_${Math.random().toString(16).slice(2, 18)}`,
      reason_code: audit.reason_code ?? null,
      before: audit.before ?? null,
      after: audit.after ?? null,
    }
    draft.audit_events = [ev, ...draft.audit_events]
  }
  state = draft
  persist()
  emit()
}

export function resetDemoData() {
  state = seedDB
  try {
    window.localStorage.removeItem(KEY)
  } catch {}
  emit()
}

/* ---------------- UI preferences ---------------- */
interface Prefs {
  numberMode: NumberMode
}
let prefs: Prefs = { numberMode: "lakh" }
const prefListeners = new Set<() => void>()
const emitPrefs = () => prefListeners.forEach((l) => l())
const DEFAULT_PREFS: Prefs = { numberMode: "lakh" }

export function usePrefs(): Prefs {
  return useSyncExternalStore(
    (l) => {
      prefListeners.add(l)
      return () => prefListeners.delete(l)
    },
    () => prefs,
    () => DEFAULT_PREFS,
  )
}
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p }
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {}
  emitPrefs()
}
