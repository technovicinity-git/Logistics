"use client"

import { useMemo, useState } from "react"
import { CheckIcon, StarIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { assignCapa, CAPA_SLA_DAYS, closeCapa } from "@/lib/mgmt"
import { daysUntil, fmtDate, labelize } from "@/lib/format"
import type { Feedback } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Bar, RowLink } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"

export function FeedbackView() {
  return (
    <Guard cap="feedback.view" module="M8">
      <FeedbackPage />
    </Guard>
  )
}

const ROOT_CAUSES = ["DELAY", "CARGO_DAMAGE", "BILLING_DISPUTE", "DOC_MISMATCH"]

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${n} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} className={`size-3.5 ${i <= n ? "fill-amber-400 text-amber-400" : "text-zinc-300"}`} aria-hidden />)}
    </span>
  )
}

const npsOf = (xs: Feedback[]) => (xs.length ? Math.round(((xs.filter((f) => f.nps >= 9).length - xs.filter((f) => f.nps <= 6).length) / xs.length) * 100) : null)

function FeedbackPage() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const rows = useMemo(() => db.feedback.filter((f) => ids.has(f.job_id)).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at)), [db.feedback, ids])
  const csat = rows.length ? rows.reduce((s, f) => s + f.csat, 0) / rows.length : null
  const nps = npsOf(rows)
  const capas = rows.filter((f) => f.capa)
  const openCapa = capas.filter((f) => f.capa!.status === "OPEN")
  const needCapa = rows.filter((f) => !f.capa && (f.csat <= 2 || f.nps <= 6))
  const health = useMemo(() => {
    const by = new Map<string, Feedback[]>()
    for (const f of rows) by.set(f.customer_id, [...(by.get(f.customer_id) ?? []), f])
    return [...by].map(([c, xs]) => ({ c, n: xs.length, csat: xs.reduce((s, f) => s + f.csat, 0) / xs.length, nps: npsOf(xs)!, open: xs.filter((f) => f.capa?.status === "OPEN").length })).sort((a, b) => a.csat - b.csat)
  }, [rows])
  const columns: Column<Feedback>[] = [
    { key: "at", header: "Received", cell: (r) => <>{fmtDate(r.submitted_at)}<span className="block text-[11px] text-muted-foreground">{labelize(r.channel)}</span></>, value: (r) => r.submitted_at },
    { key: "cust", header: "Customer · job", cell: (r) => <><span className="block max-w-48 truncate">{ix.party.get(r.customer_id)?.name}</span><Mono className="text-[11px] text-muted-foreground">{ix.job.get(r.job_id)?.job_no}</Mono></>, value: (r) => ix.party.get(r.customer_id)?.name },
    { key: "csat", header: "CSAT", cell: (r) => <Stars n={r.csat} />, value: (r) => r.csat },
    { key: "nps", header: "NPS", align: "right", cell: (r) => <span className={r.nps <= 6 ? "font-medium text-red-700" : r.nps >= 9 ? "text-emerald-700" : ""}>{r.nps}</span>, value: (r) => r.nps },
    { key: "rc", header: "Root cause", cell: (r) => (r.root_cause ? <StatusBadge value={r.root_cause} tone="amber" /> : <span className="text-muted-foreground">—</span>), value: (r) => r.root_cause },
    { key: "c", header: "Comment", cell: (r) => <span className="block max-w-72 text-xs">{r.comment}</span>, value: (r) => r.comment },
    { key: "capa", header: "CAPA", cell: (r) => (r.capa ? <StatusBadge value={r.capa.status} tone={r.capa.status === "OPEN" ? "amber" : "green"} /> : <span className="text-muted-foreground">—</span>), value: (r) => r.capa?.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M8 · Management"
        steps="Step 35"
        title="Customer feedback"
        description="A survey goes out automatically on POD or job closing by email, portal or WhatsApp. Low scores carry a structured root cause and get a corrective and preventive action (CAPA) with a 7-day SLA; account health also shows on the customer profile in CRM (FR-MIS-005)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Average CSAT" value={csat != null ? `${csat.toFixed(1)} / 5` : "—"} hint={`${rows.length} responses`} />
        <Stat label="Net Promoter Score" value={nps ?? "—"} hint="% promoters − % detractors" tone={nps != null && nps < 30 ? "warning" : "default"} />
        <Stat label="Open CAPAs" value={openCapa.length} tone={openCapa.some((f) => (daysUntil(f.capa!.due) ?? 1) < 0) ? "critical" : openCapa.length ? "warning" : "default"} />
        <Stat label="Low scores without CAPA" value={needCapa.length} tone={needCapa.length ? "critical" : "good"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Section title="Corrective & preventive actions" description={`SLA ${CAPA_SLA_DAYS} days from assignment`} className="xl:col-span-2">
          {needCapa.length + openCapa.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing open.</p>
          ) : (
            <ul className="divide-y text-sm">
              {needCapa.map((f) => <AssignRow key={f.id} f={f} />)}
              {openCapa.map((f) => <CapaRow key={f.id} f={f} />)}
            </ul>
          )}
        </Section>
        <Section title="Root causes" description="Structured failure reasons on low scores">
          <ul className="space-y-2 text-sm">
            {ROOT_CAUSES.map((rc) => {
              const n = rows.filter((f) => f.root_cause === rc).length
              return (
                <li key={rc}>
                  <div className="flex justify-between"><span>{labelize(rc)}</span><span className="tabular">{n}</span></div>
                  <Bar value={n} max={Math.max(1, ...ROOT_CAUSES.map((x) => rows.filter((f) => f.root_cause === x).length))} tone="amber" />
                </li>
              )
            })}
          </ul>
        </Section>
      </div>
      <Section title="Account health" description="Per customer, lowest CSAT first" className="mt-4">
        <ul className="divide-y text-sm">
          {health.map((h) => (
            <li key={h.c} className="flex flex-wrap items-center gap-3 py-2">
              <RowLink href={`/crm/customers/${h.c}`}>{ix.party.get(h.c)?.name}</RowLink>
              <Stars n={Math.round(h.csat)} />
              <span className="text-xs text-muted-foreground">CSAT {h.csat.toFixed(1)} · NPS {h.nps} · {h.n} response(s)</span>
              {h.open > 0 && <StatusBadge value="OPEN" tone="amber" label={`${h.open} open CAPA`} />}
            </li>
          ))}
        </ul>
      </Section>
      <h2 className="mt-6 mb-2 text-sm font-semibold">Responses</h2>
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} search={(r) => `${ix.party.get(r.customer_id)?.name} ${r.comment}`} filters={[{ key: "rc", label: "Root cause", options: opts(rows.map((r) => r.root_cause ?? ""), labelize), get: (r) => r.root_cause }, { key: "ch", label: "Channel", options: opts(rows.map((r) => r.channel), labelize), get: (r) => r.channel }]} exportName="feedback" />
    </>
  )
}

function CapaRow({ f }: { f: Feedback }) {
  const ix = useIndex()
  const run = useRun()
  const { can } = useSession()
  const d = Math.ceil(daysUntil(f.capa!.due) ?? 0)
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div>{f.capa!.action}</div>
        <div className="text-xs text-muted-foreground">{ix.party.get(f.customer_id)?.name} · {labelize(f.root_cause)} · owner {ix.user.get(f.capa!.owner_id)?.name}</div>
      </div>
      <span className={`text-xs ${d < 0 ? "font-medium text-red-700" : d <= 2 ? "text-amber-700" : "text-muted-foreground"}`}>{d < 0 ? `SLA breached ${-d} d` : `due in ${d} d`} · {fmtDate(f.capa!.due)}</span>
      {can("feedback.manage") && <Button size="xs" variant="outline" onClick={() => run((p) => closeCapa(f.id, p), "CAPA closed")}><CheckIcon /> Close</Button>}
    </li>
  )
}

function AssignRow({ f }: { f: Feedback }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { can } = useSession()
  const staff = db.users.filter((u) => ["operations", "branch_manager", "sales_cs", "transport_mgr", "accounts"].includes(u.role_id))
  const [action, setAction] = useState("")
  const [owner, setOwner] = useState(staff[0]?.id ?? "")
  return (
    <li className="space-y-2 py-2.5">
      <div className="flex items-center gap-2"><StatusBadge value="NEEDS_CAPA" tone="red" label="Needs CAPA" /><span>{ix.party.get(f.customer_id)?.name}</span><span className="text-xs text-muted-foreground">“{f.comment}”</span></div>
      {can("feedback.manage") && (
        <div className="flex flex-wrap gap-1.5">
          <Input className="h-7 min-w-64 flex-1 text-xs" placeholder="Corrective action" value={action} onChange={(e) => setAction(e.target.value)} aria-label="Corrective action" />
          <NativeSelect className="h-7 text-xs" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
            {staff.map((u) => <NativeSelectOption key={u.id} value={u.id}>{u.name}</NativeSelectOption>)}
          </NativeSelect>
          <Button size="xs" disabled={!action.trim()} onClick={() => run((p) => assignCapa(f.id, action, owner, p), "CAPA assigned")}>Assign</Button>
        </div>
      )}
    </li>
  )
}
