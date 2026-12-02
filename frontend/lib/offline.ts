"use client"

/* Field PWA offline queue (NFR offline-first): actions captured without
 * connectivity are stored locally with a client idempotency key and replayed
 * in order when the device is back online. The server side (capturePod,
 * submitTripExpense, recordGateOut) treats a repeated key as a no-op. */
import { useSyncExternalStore } from "react"
import type { EffectivePermissions } from "./rbac"
import type { Problem } from "./workflow"
import { capturePod, submitTripExpense } from "./transport"
import { recordGateOut } from "./customs"

export type QueuedAction =
  | { clientId: string; at: string; kind: "pod"; label: string; tripId: string; input: Parameters<typeof capturePod>[1] }
  | { clientId: string; at: string; kind: "expense"; label: string; input: Parameters<typeof submitTripExpense>[0] }
  | { clientId: string; at: string; kind: "gate"; label: string; gpId: string }

const KEY = "erp.field.queue"
const NET = "erp.field.offline"
type State = { queue: QueuedAction[]; offline: boolean }
let state: State = { queue: [], offline: false }
let loaded = false
const subs = new Set<() => void>()
const emit = () => subs.forEach((f) => f())

function load() {
  if (loaded || typeof window === "undefined") return
  loaded = true
  try {
    state = { queue: JSON.parse(localStorage.getItem(KEY) ?? "[]"), offline: localStorage.getItem(NET) === "1" }
  } catch {
    state = { queue: [], offline: false }
  }
}
function save() {
  localStorage.setItem(KEY, JSON.stringify(state.queue))
  localStorage.setItem(NET, state.offline ? "1" : "0")
  emit()
}

const EMPTY: State = { queue: [], offline: false }
export function useOffline() {
  return useSyncExternalStore(
    (f) => {
      load()
      subs.add(f)
      emit()
      return () => subs.delete(f)
    },
    () => (loaded ? state : EMPTY),
    () => EMPTY,
  )
}

export const clientId = () => `cli_${crypto.randomUUID()}`
export const isOffline = () => (load(), state.offline || (typeof navigator !== "undefined" && !navigator.onLine))

export function setOffline(v: boolean) {
  load()
  state = { ...state, offline: v }
  save()
}

export function enqueue(a: QueuedAction) {
  load()
  state = { ...state, queue: [...state.queue, a] }
  save()
}

/** Replay everything; failed items stay queued with their error so the user can see why. */
export function flush(p: EffectivePermissions): { synced: number; failed: { a: QueuedAction; err: Problem }[] } {
  load()
  const failed: { a: QueuedAction; err: Problem }[] = []
  let synced = 0
  for (const a of state.queue) {
    const err =
      a.kind === "pod" ? capturePod(a.tripId, { ...a.input, offline: true, clientId: a.clientId }, p) : a.kind === "expense" ? submitTripExpense({ ...a.input, clientId: a.clientId }, p) : recordGateOut(a.gpId, p, { offline: true, clientId: a.clientId })
    if (err) failed.push({ a, err })
    else synced++
  }
  state = { ...state, queue: failed.map((f) => f.a) }
  save()
  return { synced, failed }
}

export function dropQueued(id: string) {
  load()
  state = { ...state, queue: state.queue.filter((a) => a.clientId !== id) }
  save()
}
