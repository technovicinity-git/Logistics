"use client"

import { useMemo } from "react"
import { CheckIcon, CameraIcon, CameraOffIcon, XIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { approveTripExpenses } from "@/lib/workflow"
import { rejectTripExpense } from "@/lib/transport"
import { fmtDateTime, labelize } from "@/lib/format"
import type { TripExpense } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function ExpensesView() {
  return (
    <Guard cap="transport.view" module="M5">
      <Expenses />
    </Guard>
  )
}

function Expenses() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const { perms } = useSession()
  const trips = useMemo(() => db.trips.filter((t) => t.job_ids.some((j) => ids.has(j))), [db.trips, ids])
  const tripIds = useMemo(() => new Set(trips.map((t) => t.id)), [trips])
  const rows = useMemo(() => db.trip_expenses.filter((e) => tripIds.has(e.trip_id)), [db.trip_expenses, tripIds])
  const pendingTrips = trips.filter((t) => rows.some((e) => e.trip_id === t.id && e.status === "SUBMITTED"))
  const columns: Column<TripExpense>[] = [
    { key: "trip", header: "Trip", cell: (r) => <Mono>{ix.trip.get(r.trip_id)?.trip_no}</Mono>, value: (r) => ix.trip.get(r.trip_id)?.trip_no },
    { key: "cat", header: "Category", cell: (r) => labelize(r.category), value: (r) => r.category },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.amount_bdt} decimals={0} />, value: (r) => r.amount_bdt },
    { key: "v", header: "Voucher", cell: (r) => (r.voucher_photo ? <CameraIcon className="size-4 text-emerald-600" aria-label="Photo attached" /> : <CameraOffIcon className="size-4 text-muted-foreground" aria-label="No photo" />), value: (r) => String(r.voucher_photo) },
    { key: "note", header: "Note", cell: (r) => <span className="text-xs">{r.note ?? "—"}</span>, value: (r) => r.note },
    { key: "by", header: "Submitted", cell: (r) => <span className="text-xs">{ix.user.get(r.submitted_by)?.name} · {fmtDateTime(r.submitted_at)}</span>, value: (r) => r.submitted_at },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]
  const pendingAmt = rows.filter((e) => e.status === "SUBMITTED").reduce((s, e) => s + e.amount_bdt, 0)

  return (
    <>
      <PageHeader
        eyebrow="M5 · Transport"
        steps="Step 19"
        title="Trip expenses"
        description="Fuel, tolls, labour and en-route costs submitted by drivers from the field app with a voucher photo, checked by the Finance Controller and settled against the driver’s advance. Whoever submits a claim can’t approve it (FR-TRN-004, SOD-04)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Trips awaiting approval" value={pendingTrips.length} tone={pendingTrips.length ? "warning" : "default"} />
        <Stat label="Pending amount" value={<Money value={pendingAmt} decimals={0} />} />
        <Stat label="Advances open" value={trips.filter((t) => !t.advance_settled && t.driver_advance_bdt).length} />
        <Stat label="Missing vouchers" value={rows.filter((e) => !e.voucher_photo && e.category !== "MISC").length} tone="critical" />
      </div>
      {pendingTrips.length > 0 && (
        <Section title="Approval queue" description="Approving settles the advance once the trip is delivered" className="mb-4">
          <div className="grid gap-3 lg:grid-cols-2">
            {pendingTrips.map((t) => {
              const ex = rows.filter((e) => e.trip_id === t.id)
              const spent = ex.filter((e) => e.status !== "REJECTED").reduce((s, e) => s + e.amount_bdt, 0)
              const bal = t.driver_advance_bdt - spent
              const own = ex.some((e) => e.submitted_by === perms?.user.id)
              return (
                <div key={t.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Mono className="font-semibold">{t.trip_no}</Mono>
                    <span className="text-xs text-muted-foreground">{t.from} → {t.to} · {ix.employee.get(t.driver_id ?? "")?.name}</span>
                    <span className="ml-auto"><StatusBadge value={t.status} /></span>
                  </div>
                  <ul className="mt-2 divide-y">
                    {ex.map((e) => (
                      <li key={e.id} className="flex items-center gap-2 py-1.5">
                        {e.voucher_photo ? <CameraIcon className="size-3.5 text-emerald-600" aria-label="Photo" /> : <CameraOffIcon className={e.category === "MISC" ? "size-3.5 text-muted-foreground" : "size-3.5 text-red-600"} aria-label={e.category === "MISC" ? "No photo (not required)" : "Photo missing"} />}
                        <span>{labelize(e.category)}</span>
                        {e.note && <span className="text-xs text-muted-foreground">· {e.note}</span>}
                        <span className="ml-auto"><Money value={e.amount_bdt} decimals={0} /></span>
                        <StatusBadge value={e.status} />
                        {e.status === "SUBMITTED" && (
                          <Can cap="transport.expense.approve">
                            <Button size="icon-xs" variant="ghost" aria-label="Reject" onClick={() => run((p) => rejectTripExpense(e.id, p), "Expense rejected")}>
                              <XIcon />
                            </Button>
                          </Can>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap items-center gap-3 border-t pt-2 text-xs">
                    <span>Advance <Money value={t.driver_advance_bdt} decimals={0} /></span>
                    <span>Spent <Money value={spent} decimals={0} /></span>
                    <span className={bal < 0 ? "font-medium text-red-700" : "font-medium"}>{bal >= 0 ? "Driver returns" : "Top-up due"} <Money value={Math.abs(bal)} decimals={0} /></span>
                    <Can cap="transport.expense.approve" fallback={<span className="ml-auto text-muted-foreground">Awaiting Finance Controller</span>}>
                      <Button size="sm" className="ml-auto" disabled={own} onClick={() => run((p) => approveTripExpenses(t.id, p), `${t.trip_no} expenses approved`)}>
                        <CheckIcon /> Approve all
                      </Button>
                    </Can>
                  </div>
                </div>
              )
            })}
          </div>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.trip.get(r.trip_id)?.trip_no} ${r.category} ${r.note ?? ""}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "cat", label: "Category", options: opts(rows.map((r) => r.category), labelize), get: (r) => r.category },
        ]}
        exportName="trip-expenses"
      />
    </>
  )
}
