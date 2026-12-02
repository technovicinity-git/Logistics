"use client"

import { useMemo, useState } from "react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { recordEmptyReturn, settleDeposit } from "@/lib/transport"
import { lineClock } from "@/lib/demurrage"
import { fmtDateTime, labelize } from "@/lib/format"
import type { EmptyReturn } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { ClockCell } from "@/components/erp/clock-cell"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"

export function EmptyReturnsView() {
  return (
    <Guard cap="transport.view" module="M5">
      <Returns />
    </Guard>
  )
}

const DEPOTS = ["Karnafuli Container Depot", "Summit Alliance ICD, Chattogram", "KDS Logistics depot, Chattogram", "Ocean Containers ICD, Sitakunda", "Kamalapur ICD empty yard"]

function Returns() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => db.empty_returns.filter((e) => ids.has(e.job_id)), [db.empty_returns, ids])
  const now = new Date(nowISO())
  const held = rows.filter((r) => r.deposit_status === "HELD")
  const pending = rows.filter((r) => r.deposit_status === "REFUND_PENDING")
  const columns: Column<EmptyReturn>[] = [
    { key: "c", header: "Container", cell: (r) => <Mono className="font-medium">{r.container_no}</Mono>, value: (r) => r.container_no },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-xs text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "depot", header: "Depot", cell: (r) => <span className="text-xs">{r.depot ?? "—"}</span>, value: (r) => r.depot },
    { key: "eir", header: "EIR", cell: (r) => <Mono className="text-xs">{r.eir_no ?? "—"}</Mono>, value: (r) => r.eir_no },
    { key: "ret", header: "Returned", cell: (r) => <span className="text-xs">{fmtDateTime(r.returned_at)}</span>, value: (r) => r.returned_at },
    { key: "clk", header: "Line clock", cell: (r) => { const c = db.containers.find((x) => x.container_no === r.container_no); return c ? <ClockCell r={lineClock(c, ix.lineSchedule.get(c.carrier_id ?? ""), now)} showAccrual /> : "—" }, value: (r) => r.returned_at ?? "" },
    { key: "dep", header: "Deposit", align: "right", cell: (r) => <Money value={r.deposit_bdt} decimals={0} />, value: (r) => r.deposit_bdt },
    { key: "ded", header: "Deducted", align: "right", cell: (r) => (r.deduction_bdt ? <Money value={r.deduction_bdt} decimals={0} /> : "—"), value: (r) => r.deduction_bdt },
    { key: "st", header: "Deposit status", cell: (r) => <StatusBadge value={r.deposit_status} />, value: (r) => r.deposit_status },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M5 · Transport"
        steps="Step 22"
        title="Empty returns & deposits"
        description="Return the empty to the carrier’s depot and record the EIR to stop line detention, then track the container deposit refund (or any damage/detention deduction) back to the customer (FR-TRN-007/008)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Empties still out" value={held.length} tone={held.length ? "warning" : "default"} />
        <Stat label="Deposits held" value={<Money value={held.reduce((s, r) => s + r.deposit_bdt, 0)} short />} />
        <Stat label="Refund pending" value={<Money value={pending.reduce((s, r) => s + r.deposit_bdt, 0)} short />} hint={`${pending.length} container(s)`} />
        <Stat label="Deducted" value={<Money value={rows.reduce((s, r) => s + r.deduction_bdt, 0)} short />} />
      </div>
      {(held.length > 0 || pending.length > 0) && (
        <Section title="Action needed" className="mb-4">
          <div className="space-y-2">
            {held.map((r) => <ReturnRow key={r.id} r={r} />)}
            {pending.map((r) => <SettleRow key={r.id} r={r} />)}
          </div>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=transport`}
        search={(r) => `${r.container_no} ${r.eir_no ?? ""} ${ix.job.get(r.job_id)?.job_no}`}
        filters={[{ key: "st", label: "Status", options: opts(rows.map((r) => r.deposit_status), labelize), get: (r) => r.deposit_status }]}
        exportName="empty-returns"
      />
    </>
  )
}

function ReturnRow({ r }: { r: EmptyReturn }) {
  const run = useRun()
  const ix = useIndex()
  const [depot, setDepot] = useState(DEPOTS[0])
  const [eir, setEir] = useState("")
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
      <Mono className="font-medium">{r.container_no}</Mono>
      <span className="text-xs text-muted-foreground">{ix.job.get(r.job_id)?.job_no} · still out</span>
      <Can cap="transport.empty_return.manage">
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <NativeSelect size="sm" value={depot} onChange={(e) => setDepot(e.target.value)} aria-label="Depot">
            {DEPOTS.map((d) => <NativeSelectOption key={d} value={d}>{d}</NativeSelectOption>)}
          </NativeSelect>
          <Input className="h-7 w-36" value={eir} onChange={(e) => setEir(e.target.value)} placeholder="EIR number" aria-label="EIR number" />
          <Button size="sm" onClick={() => run((p) => recordEmptyReturn(r.id, depot, eir, p), "Empty returned; detention clock stopped")}>Record return</Button>
        </span>
      </Can>
    </div>
  )
}

function SettleRow({ r }: { r: EmptyReturn }) {
  const run = useRun()
  const [ded, setDed] = useState("0")
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-sm">
      <Mono className="font-medium">{r.container_no}</Mono>
      <span className="text-xs text-muted-foreground">Returned {fmtDateTime(r.returned_at)} · EIR {r.eir_no} · deposit <Money value={r.deposit_bdt} decimals={0} /></span>
      <Can cap="transport.empty_return.manage">
        <span className="ml-auto flex items-center gap-2">
          <Input className="h-7 w-28 text-right" inputMode="numeric" value={ded} onChange={(e) => setDed(e.target.value.replace(/\D/g, ""))} aria-label="Deduction (BDT)" />
          <Button size="sm" variant="outline" onClick={() => run((p) => settleDeposit(r.id, Number(ded), p), Number(ded) ? "Deposit settled with deduction" : "Deposit refunded")}>Settle deposit</Button>
        </span>
      </Can>
    </div>
  )
}
