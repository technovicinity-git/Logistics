"use client"

import { Suspense, useMemo, useState } from "react"
import { useSearchParams } from "next/navigation"
import { PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds, useScopedJobs } from "@/lib/lookups"
import { CLAIM_FLOW, CLAIM_TYPES, openClaim, updateClaim } from "@/lib/finance"
import { daysUntil, fmtDate, labelize } from "@/lib/format"
import type { Claim } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Section, KV, RowLink } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function ClaimsView() {
  return (
    <Guard cap={["finance.claim.manage", "finance.invoice.view"]} module="M7">
      <Suspense>
        <Claims />
      </Suspense>
    </Guard>
  )
}

const CLOSED = ["SETTLED", "REJECTED", "WITHDRAWN"]

function Claims() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const [newOpen, setNewOpen] = useState(false)
  const sel = useSearchParams().get("claim")
  const rows = useMemo(() => db.claims.filter((c) => ids.has(c.job_id)), [db.claims, ids])
  const open = rows.filter((c) => !CLOSED.includes(c.status))
  const near = open.filter((c) => (daysUntil(c.limitation_date) ?? 999) < 90)
  const current = rows.find((c) => c.id === sel) ?? open[0] ?? null
  const columns: Column<Claim>[] = [
    { key: "no", header: "Claim", cell: (r) => <Mono className="font-medium">{r.claim_no}</Mono>, value: (r) => r.claim_no },
    { key: "type", header: "Type", cell: (r) => <>{labelize(r.type)}<span className="block text-[11px] text-muted-foreground">{r.source === "E_POD" ? "Raised from e-POD exception" : "Opened manually"}</span></>, value: (r) => r.type },
    { key: "cp", header: "Against · job", cell: (r) => <><span className="block max-w-48 truncate">{r.counterparty}</span><Mono className="block text-[11px] text-muted-foreground">{ix.job.get(r.job_id)?.job_no}</Mono></>, value: (r) => r.counterparty },
    { key: "claimed", header: "Claimed", align: "right", cell: (r) => <Money value={r.claimed_bdt} decimals={0} />, value: (r) => r.claimed_bdt },
    { key: "rec", header: "Recovered", align: "right", cell: (r) => (r.recovered_bdt ? <Money value={r.recovered_bdt} decimals={0} /> : <span className="text-muted-foreground">—</span>), value: (r) => r.recovered_bdt },
    { key: "lim", header: "Limitation", cell: (r) => { const d = daysUntil(r.limitation_date) ?? 0; return <span className={!CLOSED.includes(r.status) && d < 90 ? "font-medium text-red-700" : ""}>{fmtDate(r.limitation_date)}</span> }, value: (r) => r.limitation_date },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 30"
        title="Claims & disputes"
        description="Cargo damage and shortage raised from e-POD exceptions, marine insurance claims, and demurrage/detention disputes, each linked to its job with survey reports, correspondence, recoveries and the statutory limitation date (FR-FIN-010)."
        actions={<Can cap="finance.claim.manage"><Button size="sm" onClick={() => setNewOpen(true)}><PlusIcon /> Open claim</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open claims" value={open.length} />
        <Stat label="Amount in dispute" value={<Money value={open.reduce((s, c) => s + c.claimed_bdt - c.recovered_bdt, 0)} short />} />
        <Stat label="Recovered to date" value={<Money value={rows.reduce((s, c) => s + c.recovered_bdt, 0)} short />} tone="good" />
        <Stat label="Limitation < 90 days" value={near.length} tone={near.length ? "critical" : "default"} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <DataTable
            rows={rows}
            columns={columns}
            rowKey={(r) => r.id}
            search={(r) => `${r.claim_no} ${r.counterparty} ${ix.job.get(r.job_id)?.job_no}`}
            filters={[
              { key: "t", label: "Type", options: opts(rows.map((r) => r.type), labelize), get: (r) => r.type },
              { key: "s", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
            ]}
            exportName="claims"
            empty="No claims on file."
            rowHref={(r) => `/finance/claims?claim=${r.id}`}
          />
        </div>
        {current ? <ClaimPanel key={current.id} c={current} /> : <Section title="Claim file"><p className="text-sm text-muted-foreground">Select a claim to see its file and record progress.</p></Section>}
      </div>
      <NewClaimDialog open={newOpen} onOpenChange={setNewOpen} />
    </>
  )
}

function ClaimPanel({ c }: { c: Claim }) {
  const ix = useIndex()
  const run = useRun()
  const { can } = useSession()
  const [status, setStatus] = useState(c.status)
  const [rec, setRec] = useState(String(c.recovered_bdt))
  const [note, setNote] = useState("")
  const job = ix.job.get(c.job_id)
  return (
    <Section title={`Claim file · ${c.claim_no}`} description={labelize(c.type)}>
      <KV cols={1} items={[["Job", job ? <RowLink key="j" href={`/jobs/${job.id}`}>{job.job_no}</RowLink> : "—"], ["Customer", ix.party.get(job?.customer_id ?? "")?.name], ["Against", c.counterparty], ["Opened", fmtDate(c.opened_at)], ["Limitation date", fmtDate(c.limitation_date)], ["Correspondence", `${c.correspondence} message(s)`]]} />
      <div className="mt-3 rounded-lg bg-muted/50 p-3 text-xs whitespace-pre-line">{c.survey_report || "No survey report yet."}</div>
      {can("finance.claim.manage") && !CLOSED.includes(c.status) && (
        <div className="mt-3 grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <Fld label="Status">
              <NativeSelect className="w-full" value={status} onChange={(e) => setStatus(e.target.value)}>
                {CLAIM_FLOW.map((s) => <NativeSelectOption key={s} value={s}>{labelize(s)}</NativeSelectOption>)}
              </NativeSelect>
            </Fld>
            <Fld label="Recovered (BDT)">
              <Input inputMode="numeric" value={rec} onChange={(e) => setRec(e.target.value.replace(/\D/g, ""))} />
            </Fld>
          </div>
          <Fld label="Correspondence / survey note">
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Insurer accepted 80 % liability" />
          </Fld>
          <Button size="sm" onClick={async () => { if (await run((p) => updateClaim(c.id, { status, recovered: Number(rec), note }, p), "Claim updated")) setNote("") }}>Save progress</Button>
        </div>
      )}
    </Section>
  )
}

function NewClaimDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const jobs = useScopedJobs()
  const run = useRun()
  const [f, setF] = useState({ jobId: "", type: "CARGO_DAMAGE", counterparty: "", amount: "", note: "" })
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const jobId = f.jobId || jobs[0]?.id || ""
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open a claim</DialogTitle>
          <DialogDescription>The limitation date is set three years out (detention/refund limitation); shorten it in the file if the contract says otherwise.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Fld label="Job" className="col-span-2">
            <NativeSelect className="w-full" value={jobId} onChange={(e) => set("jobId", e.target.value)}>
              {jobs.map((j) => <NativeSelectOption key={j.id} value={j.id}>{j.job_no}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
          <Fld label="Type">
            <NativeSelect className="w-full" value={f.type} onChange={(e) => set("type", e.target.value)}>
              {CLAIM_TYPES.map((t) => <NativeSelectOption key={t} value={t}>{labelize(t)}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
          <Fld label="Claimed (BDT)">
            <Input inputMode="numeric" value={f.amount} onChange={(e) => set("amount", e.target.value.replace(/\D/g, ""))} />
          </Fld>
          <Fld label="Against (carrier / insurer / vendor)" className="col-span-2">
            <Input value={f.counterparty} onChange={(e) => set("counterparty", e.target.value)} />
          </Fld>
          <Fld label="Initial note" className="col-span-2">
            <Textarea value={f.note} onChange={(e) => set("note", e.target.value)} />
          </Fld>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={async () => { if (await run((p) => openClaim({ jobId, type: f.type, counterparty: f.counterparty, amount: Number(f.amount), note: f.note }, p), "Claim opened")) { onOpenChange(false); setF({ jobId: "", type: "CARGO_DAMAGE", counterparty: "", amount: "", note: "" }) } }}>Open claim</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
