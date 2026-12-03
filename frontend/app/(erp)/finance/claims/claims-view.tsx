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
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { money, optText, pick, positive, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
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
  const { can } = useSession()
  const job = ix.job.get(c.job_id)
  return (
    <Section title={`Claim file · ${c.claim_no}`} description={labelize(c.type)}>
      <KV cols={1} items={[["Job", job ? <RowLink key="j" href={`/jobs/${job.id}`}>{job.job_no}</RowLink> : "—"], ["Customer", ix.party.get(job?.customer_id ?? "")?.name], ["Against", c.counterparty], ["Opened", fmtDate(c.opened_at)], ["Limitation date", fmtDate(c.limitation_date)], ["Correspondence", `${c.correspondence} message(s)`]]} />
      <div className="mt-3 rounded-lg bg-muted/50 p-3 text-xs whitespace-pre-line">{c.survey_report || "No survey report yet."}</div>
      {can("finance.claim.manage") && !CLOSED.includes(c.status) && (
        <ClaimProgressForm key={c.id} c={c} />
      )}
    </Section>
  )
}

function progressSchema(claimed: number) {
  return z.object({
    status: z.enum(CLAIM_FLOW),
    recovered: money("Recovered").max(claimed, `Can’t recover more than the ৳${claimed.toLocaleString("en-IN")} claimed`),
    note: optText("Note", 1000),
  })
}

function ClaimProgressForm({ c }: { c: Claim }) {
  const run = useRun()
  const form = useZodForm(progressSchema(c.claimed_bdt), { status: c.status as (typeof CLAIM_FLOW)[number], recovered: c.recovered_bdt, note: "" })
  return (
    <ZForm form={form} className="mt-3 grid gap-2" onSubmit={async (v) => { if (await run((p) => updateClaim(c.id, v, p), "Claim updated")) form.reset({ ...v, note: "" }) }}>
      <div className="grid grid-cols-2 gap-2">
        <ZSelect name="status" label="Status" options={CLAIM_FLOW.map((s) => ({ value: s, label: labelize(s) }))} />
        <ZInput name="recovered" label="Recovered (BDT)" type="number" min={0} inputMode="numeric" />
      </div>
      <ZTextarea name="note" label="Correspondence / survey note" placeholder="e.g. Insurer accepted 80 % liability" />
      <ZSubmit size="sm">Save progress</ZSubmit>
    </ZForm>
  )
}

const claimSchema = z.object({
  jobId: pick("Job"),
  type: z.enum(CLAIM_TYPES),
  amount: positive("Claimed amount"),
  counterparty: text("Counterparty", 3, 120),
  note: optText("Note", 1000),
})

function NewClaimDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Open a claim</DialogTitle>
          <DialogDescription>The limitation date is set three years out (detention/refund limitation); shorten it in the file if the contract says otherwise.</DialogDescription>
        </DialogHeader>
        {open && <NewClaimForm onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function NewClaimForm({ onClose }: { onClose: () => void }) {
  const jobs = useScopedJobs()
  const run = useRun()
  const form = useZodForm(claimSchema, { jobId: jobs[0]?.id ?? "", type: "CARGO_DAMAGE", amount: Number.NaN, counterparty: "", note: "" })
  return (
    <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => openClaim(v, p), "Claim opened")) onClose() }}>
      <div className="grid grid-cols-2 gap-3">
        <ZSelect name="jobId" label="Job" className="col-span-2" options={jobs.map((j) => ({ value: j.id, label: j.job_no }))} />
        <ZSelect name="type" label="Type" options={CLAIM_TYPES.map((t) => ({ value: t, label: labelize(t) }))} />
        <ZInput name="amount" label="Claimed (BDT)" type="number" min={0} inputMode="numeric" />
        <ZInput name="counterparty" label="Against (carrier / insurer / vendor)" className="col-span-2" />
        <ZTextarea name="note" label="Initial note" className="col-span-2" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit>Open claim</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
