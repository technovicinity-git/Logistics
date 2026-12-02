"use client"

import { useState } from "react"
import { FileCheckIcon, FileXIcon, RotateCwIcon, SendIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { markFiled, renewLicence, renewalTier, TAX_WINDOWS, taxWindowIndex } from "@/lib/mgmt"
import { fmtDate, labelize } from "@/lib/format"
import type { CompanyLicence, ComplianceFiling } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export function ComplianceView() {
  return (
    <Guard cap="compliance.view" module="M8">
      <Compliance />
    </Guard>
  )
}

function Compliance() {
  const db = useDB()
  const ix = useIndex()
  const today = nowISO().slice(0, 10)
  const lic = db.company_licences
  const filings = [...db.compliance_filings].sort((a, b) => a.due_date.localeCompare(b.due_date))
  const state = (l: CompanyLicence) => (!l.expiry_date ? "VALID" : renewalTier(l.expiry_date, today).days < 0 ? "EXPIRED" : renewalTier(l.expiry_date, today).days <= 30 ? "EXPIRING" : "VALID")
  const win = taxWindowIndex(nowISO())
  const cols: Column<CompanyLicence>[] = [
    { key: "name", header: "Licence / registration", cell: (r) => <><span className="font-medium">{r.name}</span><span className="block text-[11px] text-muted-foreground">{labelize(r.type)} · {r.authority}</span></>, value: (r) => r.name },
    { key: "no", header: "Number", cell: (r) => <Mono className="text-xs">{r.number}</Mono>, value: (r) => r.number },
    { key: "br", header: "Branch", cell: (r) => ix.branch.get(r.branch_id)?.code, value: (r) => ix.branch.get(r.branch_id)?.code },
    { key: "exp", header: "Expiry", cell: (r) => { if (!r.expiry_date) return <span className="text-muted-foreground">No expiry</span>; const d = renewalTier(r.expiry_date, today).days; return <>{fmtDate(r.expiry_date)}<span className={cn("block text-[11px]", d < 0 ? "font-medium text-red-700" : d <= 30 ? "text-amber-700" : "text-muted-foreground")}>{d < 0 ? `${-d} days ago` : `in ${d} days`}</span></> }, value: (r) => r.expiry_date },
    { key: "doc", header: "Copy in vault", cell: (r) => (r.document ? <FileCheckIcon className="size-4 text-emerald-600" aria-label="On file" /> : <FileXIcon className="size-4 text-red-600" aria-label="Missing" />), value: (r) => String(r.document) },
    { key: "st", header: "Status", cell: (r) => <StatusBadge value={state(r)} tone={state(r) === "EXPIRED" ? "red" : state(r) === "EXPIRING" ? "amber" : "green"} />, value: (r) => state(r) },
    { key: "act", header: "", noExport: true, cell: (r) => (state(r) !== "VALID" ? <LicenceRenew l={r} /> : null) },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M8 · Management"
        steps="Step 34"
        title="Compliance vault"
        description="Trade licences, C&F agent licences per Custom House, freight-forwarder, port and IATA registrations, IRC/ERC and BIN/TIN, with renewal alerts; plus the statutory filing calendar: monthly Mushak 9.1, VDS certificates, OEMS overdue-EXP reports, the bond audit and the Finance Act 2026 income-tax windows (FR-MIS-004)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Licences on record" value={lic.length} />
        <Stat label="Expired" value={lic.filter((l) => state(l) === "EXPIRED").length} tone={lic.some((l) => state(l) === "EXPIRED") ? "critical" : "default"} hint="Blocks filing under that licence" />
        <Stat label="Expiring ≤ 30 days" value={lic.filter((l) => state(l) === "EXPIRING").length} tone="warning" />
        <Stat label="Filings due" value={filings.filter((f) => f.status !== "FILED").length} hint={filings.find((f) => f.status !== "FILED") ? `next ${fmtDate(filings.find((f) => f.status !== "FILED")!.due_date)}` : undefined} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Section title="Filing calendar" className="xl:col-span-2">
          <ul className="divide-y text-sm">
            {filings.map((f) => <FilingRow key={f.id} f={f} today={today} />)}
          </ul>
        </Section>
        <Section title="Income-tax filing windows" description="Finance Act 2026 · company return">
          <ol className="space-y-2 text-sm">
            {TAX_WINDOWS.map((w, i) => (
              <li key={w.months} className={cn("rounded-lg border p-2.5", i === win && "border-primary bg-primary/5")}>
                <div className="flex items-center justify-between font-medium">{w.months}{i === win && <StatusBadge value="NOW" tone="blue" label="Current window" />}</div>
                <div className="text-xs text-muted-foreground">{w.effect}</div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Licences & registrations</h2>
      <DataTable rows={lic} columns={cols} rowKey={(r) => r.id} search={(r) => `${r.name} ${r.number} ${r.authority}`} filters={[{ key: "t", label: "Type", options: opts(lic.map((l) => l.type), labelize), get: (r) => r.type }, { key: "s", label: "Status", options: opts(lic.map(state), labelize), get: state }]} exportName="licences" />
    </>
  )
}

function FilingRow({ f, today }: { f: ComplianceFiling; today: string }) {
  const run = useRun()
  const { can } = useSession()
  const [ack, setAck] = useState("")
  const d = renewalTier(f.due_date, today).days
  const canFile = can("compliance.manage") || can("finance.invoice.finalize")
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="font-medium">{f.name}</div>
        <div className="text-xs text-muted-foreground">{labelize(f.type)} · period {f.period} · due {fmtDate(f.due_date)}{f.status !== "FILED" && <span className={d < 0 ? "font-medium text-red-700" : d <= 7 ? "text-amber-700" : ""}> ({d < 0 ? `${-d} d overdue` : `${d} d left`})</span>}{f.note ? ` · ${f.note}` : ""}</div>
      </div>
      <StatusBadge value={f.status} tone={f.status === "FILED" ? "green" : d < 0 ? "red" : d <= 15 ? "amber" : "gray"} />
      {f.status !== "FILED" && canFile && (
        <span className="flex items-center gap-1.5">
          <Input className="h-7 w-36 text-xs" placeholder="Acknowledgement no." value={ack} onChange={(e) => setAck(e.target.value)} aria-label="Acknowledgement number" />
          <Button size="xs" variant="outline" disabled={!ack.trim()} onClick={() => run((p) => markFiled(f.id, ack, p), "Filing recorded")}><SendIcon /> Mark filed</Button>
        </span>
      )}
    </li>
  )
}

function LicenceRenew({ l }: { l: CompanyLicence }) {
  const run = useRun()
  const { can } = useSession()
  const [d, setD] = useState("")
  if (!can("compliance.manage")) return null
  return (
    <span className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <Input type="date" className="h-7 w-36 text-xs" value={d} onChange={(e) => setD(e.target.value)} aria-label="Renewed until" />
      <Button size="xs" variant="outline" disabled={!d} onClick={() => run((p) => renewLicence(l.id, d, p), "Licence renewed")}><RotateCwIcon /> Renew</Button>
    </span>
  )
}
