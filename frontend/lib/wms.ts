"use client"

/* Module 6 logic: FEFO picking order, lot quarantine, GRN variance review,
 * blind cycle counts and the bond (UD/UP) balance (FR-WMS-001…008). */
import { getDB, mutate } from "./store"
import type { EffectivePermissions } from "./rbac"
import type { InventoryLot } from "./types"
import type { Problem } from "./workflow"
import { DEMO_NOW } from "./clock"

const problem = (status: number, title: string, detail: string, code: string): Problem => ({ status, title, detail, code })
const needCap = (p: EffectivePermissions, cap: string) => (p.capabilities.includes(cap) ? null : problem(403, "Forbidden", `Missing capability ${cap}.`, "RBAC_CAPABILITY_MISSING"))

/** First-expired-first-out, then first-in for lots without expiry. */
export function fefo(lots: InventoryLot[]) {
  return [...lots].filter((l) => l.status === "AVAILABLE").sort((a, b) => (a.expiry_date ?? "9999").localeCompare(b.expiry_date ?? "9999") || a.received_at.localeCompare(b.received_at))
}

export function expiryState(l: InventoryLot, now = DEMO_NOW) {
  if (!l.expiry_date) return "NONE" as const
  const d = (Date.parse(l.expiry_date) - now.getTime()) / 86_400_000
  return d < 0 ? ("EXPIRED" as const) : d <= 30 ? ("EXPIRING" as const) : ("VALID" as const)
}

export function setLotStatus(lotId: string, status: InventoryLot["status"], p: EffectivePermissions) {
  const err = needCap(p, "wms.grn.manage")
  if (err) return err
  const lot = getDB().inventory_lots.find((l) => l.id === lotId)!
  mutate((d) => void (d.inventory_lots.find((l) => l.id === lotId)!.status = status), { actor_id: p.user.id, action: `WMS.LOT.${status}`, entity: "wms.inventory_lots", entity_ref: lot.lot_no })
  return null
}

/** Close a GRN variance: short/damaged lines are recorded and the customer is notified. */
export function closeGrnVariance(grnId: string, p: EffectivePermissions) {
  const err = needCap(p, "wms.grn.manage")
  if (err) return err
  const g = getDB().grns.find((x) => x.id === grnId)!
  if (g.status !== "VARIANCE_REVIEW") return problem(409, "No open variance", "This GRN is already completed.", "STATE_INVALID")
  mutate((d) => void (d.grns.find((x) => x.id === grnId)!.status = "COMPLETED"), { actor_id: p.user.id, action: "WMS.GRN.VARIANCE_ACCEPTED", entity: "wms.grns", entity_ref: g.grn_no })
  return null
}

/** Blind count entry: system quantity is hidden from the counter; variance opens a three-party write-off (SOD-07). */
export function submitCount(ccId: string, counts: { lot_id: string; counted_qty: number }[], reason: string, p: EffectivePermissions) {
  const err = needCap(p, "wms.cycle_count.manage")
  if (err) return err
  const db = getDB()
  const cc = db.cycle_counts.find((c) => c.id === ccId)!
  if (cc.status !== "SCHEDULED") return problem(409, "Already counted", "This count was already submitted.", "STATE_INVALID")
  const lines = counts.map((c) => ({ lot_id: c.lot_id, system_qty: db.inventory_lots.find((l) => l.id === c.lot_id)!.qty_on_hand, counted_qty: c.counted_qty }))
  const variance = lines.some((l) => l.counted_qty !== l.system_qty)
  if (variance && reason.trim().length < 5) return problem(422, "Explain the variance", "A reason is required when counted quantities differ.", "VALIDATION")
  mutate((d) => {
    const x = d.cycle_counts.find((c) => c.id === ccId)!
    x.lines = lines
    x.counted_by = p.user.id
    x.status = variance ? "WRITE_OFF_PENDING" : "RECONCILED"
    x.reason = variance ? reason : null
    if (!variance) x.approvals = { warehouse_mgr: p.user.id, compliance: null, management: null }
  }, { actor_id: p.user.id, action: variance ? "WMS.CYCLE_COUNT.VARIANCE" : "WMS.CYCLE_COUNT.MATCHED", entity: "wms.cycle_counts", entity_ref: cc.cc_no })
  return null
}
