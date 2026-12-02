"use client"

import type { ClockResult } from "@/lib/demurrage"
import { relative, usd } from "@/lib/format"
import { StatusBadge } from "./ui"

/** Compact state of a demurrage/detention clock: free time left, or charging day and accrual. */
export function ClockCell({ r, showAccrual = false }: { r: ClockResult; showAccrual?: boolean }) {
  if (r.state === "NOT_STARTED") return <StatusBadge value="NOT_STARTED" label="Not started" />
  if (r.state === "STOPPED") return <StatusBadge value="STOPPED" label={r.chargeable_days ? `Stopped · ${r.chargeable_days} d charged` : "Stopped in free time"} />
  if (r.state === "CHARGING")
    return (
      <span className="inline-flex items-center gap-1.5">
        <StatusBadge value="CHARGING" label={`Charging · day ${r.chargeable_days}`} />
        {showAccrual && <span className="text-xs text-red-700 tabular">{usd(r.accrued_usd)}</span>}
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusBadge value={r.alert === "NONE" ? "IN_FREE_TIME" : r.alert} label={r.alert === "NONE" ? "Free time" : r.alert === "T24" ? "≤ 24 h left" : "≤ 48 h left"} />
      <span className="text-xs text-muted-foreground">{relative(r.free_until)}</span>
    </span>
  )
}
