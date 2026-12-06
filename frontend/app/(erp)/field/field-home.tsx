"use client"

import Link from "next/link"
import { MapPinIcon, PlayIcon, PenLineIcon, ReceiptIcon, ClockIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { startTrip } from "@/lib/transport"
import { fmtDateTime, relative } from "@/lib/format"
import { useSession } from "@/components/erp/session"
import { StatusBadge, Mono, Money, EmptyState, PageHeader } from "@/components/erp/ui"
import { OfflineToggle, SyncBanner } from "@/components/erp/offline-controls"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useMyTrips } from "./use-my-trips"
import { ROLES_ENFORCED } from "@/lib/access-mode"

export function FieldHome() {
  const db = useDB()
  const run = useRun()
  const { can } = useSession()
  const trips = useMyTrips()
  if (!can("field.pod")) {
    return (
      <EmptyState title="Port gate duty">
        Your role records gate-outs from the field. <Link href="/field/port-gate" className="text-primary underline">Open port gate</Link>
      </EmptyState>
    )
  }
  const live = trips.filter((t) => t.status !== "DELIVERED" && t.status !== "CANCELLED")
  const done = trips.filter((t) => t.status === "DELIVERED").slice(0, 5)
  return (
    <>
      <PageHeader
        eyebrow="Field operations"
        title={ROLES_ENFORCED ? "My trips" : "Driver trips"}
        description="Dispatched and running trips: start a trip, add road expenses, and capture the proof of delivery at the consignee."
        actions={<OfflineToggle />}
      />
      <SyncBanner />
      {live.length === 0 && <EmptyState title="No active trip">The dispatcher will assign your next trip here.</EmptyState>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {live.map((t) => {
        const exp = db.trip_expenses.filter((e) => e.trip_id === t.id)
        return (
          <article key={t.id} className="rounded-xl border bg-card p-4 shadow-xs">
            <div className="flex items-center gap-2">
              <Mono className="font-semibold">{t.trip_no}</Mono>
              <StatusBadge value={t.status} />
              <span className="ml-auto text-xs text-muted-foreground">{t.challan_no}</span>
            </div>
            <div className="mt-2 flex items-start gap-2 text-sm"><MapPinIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />{t.route}</div>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground"><ClockIcon className="size-3.5" /> Agreed ETA {fmtDateTime(t.agreed_eta)} ({relative(t.agreed_eta)})</div>
            <div className="mt-2 text-xs">Containers: {t.container_nos.join(", ") || "—"} · {t.packages} pkgs · {t.gross_kg.toLocaleString("en-IN")} kg</div>
            <div className="mt-1 text-xs">Advance <Money value={t.driver_advance_bdt} decimals={0} /> · expenses {exp.length} (<Money value={exp.reduce((s, e) => s + e.amount_bdt, 0)} decimals={0} />)</div>
            {t.alerts.length > 0 && <div className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900">{t.alerts.at(-1)!.text}</div>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              {t.status === "DISPATCHED" && <Button className="col-span-2" onClick={() => run((p) => startTrip(t.id, p), "Trip started")}><PlayIcon /> Start trip</Button>}
              {t.status === "IN_TRANSIT" && <Button nativeButton={false} render={<Link href={`/field/pod?trip=${t.id}`} />}><PenLineIcon /> Capture POD</Button>}
              <Button variant="outline" className={t.status === "IN_TRANSIT" ? "" : "col-span-2"} nativeButton={false} render={<Link href={`/field/trip-expense?trip=${t.id}`} />}><ReceiptIcon /> Add expense</Button>
            </div>
          </article>
        )
      })}
      </div>
      {done.length > 0 && (
        <div className="mt-6">
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Recently delivered</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {done.map((t) => <li key={t.id} className="flex items-center gap-2 px-3 py-2"><Mono>{t.trip_no}</Mono><span className="truncate text-xs text-muted-foreground">{t.route}</span><span className="ml-auto text-xs">{fmtDateTime(t.delivered_at)}</span></li>)}
          </ul>
        </section>
        </div>
      )}
    </>
  )
}
