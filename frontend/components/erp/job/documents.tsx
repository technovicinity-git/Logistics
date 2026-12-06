"use client"

import { useState } from "react"
import { CheckIcon, ScanSearchIcon, XIcon, SendIcon, BadgeCheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { DOC_LABEL, jobReadiness, verifyDocuments, applyPermit, answerPermitQuery, simulatePermitApproval } from "@/lib/jobs"
import { canFileGD, waiveDiscrepancy } from "@/lib/workflow"
import { fmtDateTime, fmtDate } from "@/lib/format"
import type { Job, BswPermit } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Section, StatusBadge, Mono, Callout, KV } from "../ui"
import { Can } from "../session"
import { DocFileCell, DocUploadButton } from "./doc-file"
import { useRun } from "../actions"
import { Button } from "@/components/ui/button"
import { RequiredMark, useZodForm, ZCheckbox, ZForm, ZInput, ZSubmit, ZTextarea } from "../rhf"
import { reason, text, z } from "@/lib/validation"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function JobDocuments({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const r = jobReadiness(db, job)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const gdBlock = job.direction === "IMPORT" ? canFileGD(db, job) : null

  return (
    <div className="space-y-4">
      {job.discrepancy_open && (
        <Callout tone="critical" title="DISCREPANCY_OPEN: Goods Declaration filing is blocked">
          {r.verification?.doc_checks ? (
            <ul className="mt-1 list-disc pl-5">
              {r.verification.doc_checks.filter((c) => !c.ok).map((c) => <li key={c.doc_type}><b className="font-medium">{c.label}:</b> {c.reason}</li>)}
            </ul>
          ) : (
            <>{r.verification?.discrepancy_count} field(s) don’t agree across the LC, invoice, packing list and transport document.</>
          )}
          <span className="mt-1 block">Get amended documents from the shipper, or a Compliance Officer can waive with a documented justification (FR-JOB-005).</span>
          <Can cap="jobs.discrepancy.waive">
            <WaiveForm jobId={job.id} />
          </Can>
        </Callout>
      )}
      {!job.discrepancy_open && gdBlock && <Callout tone="warning" title="GD filing not yet possible">{gdBlock}</Callout>}

      <Section
        title="Document checklist"
        description={`FR-JOB-003 · generated for ${job.direction.toLowerCase()} ${job.bonded ? "· bonded" : ""} · ${r.received}/${r.total} received`}
        action={
          <Can cap="jobs.document.verify">
            <Button size="sm" onClick={() => setVerifyOpen(true)} disabled={r.received < r.total}>
              <ScanSearchIcon /> Cross-verify
            </Button>
          </Can>
        }
        contentClassName="px-0"
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Document</TableHead>
              <TableHead>ASYCUDA</TableHead>
              <TableHead>File</TableHead>
              <TableHead>Ver.</TableHead>
              <TableHead>SHA-256</TableHead>
              <TableHead>Scan</TableHead>
              <TableHead>Uploaded</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.docs.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="pl-4 font-medium">{DOC_LABEL[d.doc_type] ?? d.doc_type}</TableCell>
                <TableCell><Mono className="text-xs">{d.asycuda_code}</Mono></TableCell>
                <TableCell><DocFileCell doc={d} job={job} uploading={busy === d.id} /></TableCell>
                <TableCell className="tabular">{d.version || "—"}</TableCell>
                <TableCell><Mono className="text-[11px] text-muted-foreground">{d.sha256 ? `${d.sha256.slice(0, 10)}…` : "—"}</Mono></TableCell>
                <TableCell><StatusBadge value={d.scan_status} /></TableCell>
                <TableCell className="text-xs whitespace-nowrap">{d.uploaded_at ? `${fmtDate(d.uploaded_at)} · ${ix.user.get(d.uploaded_by ?? "")?.name ?? "Portal"}` : "—"}</TableCell>
                <TableCell><StatusBadge value={d.status} /></TableCell>
                <TableCell className="pr-4 text-right">
                  <DocUploadButton doc={d} onUploading={(b) => setBusy(b ? d.id : null)} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="px-4 pt-2 text-xs text-muted-foreground">Click a file to view it. Files go to encrypted object storage after a malware scan (in this demo: your browser’s storage); superseded versions stay in the vault (append-only).</p>
      </Section>

      {r.verification && (
        <Section
          title="Cross-verification"
          description={`Verified ${fmtDateTime(r.verification.verified_at)} by ${ix.user.get(r.verification.verified_by)?.name ?? "—"}`}
          action={<StatusBadge value={r.verification.result} />}
          contentClassName="px-0"
        >
          {r.verification.doc_checks ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Document</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="pr-4">Issue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.verification.doc_checks.map((c) => (
                  <TableRow key={c.doc_type} className={cn(!c.ok && "bg-red-50/70")}>
                    <TableCell className="pl-4 font-medium">
                      <span className="inline-flex items-center gap-1.5">
                        {c.ok ? <CheckIcon className="size-3.5 text-emerald-600" aria-label="OK" /> : <XIcon className="size-3.5 text-red-600" aria-label="Issue" />}
                        {c.label}
                      </span>
                    </TableCell>
                    <TableCell className={cn("text-xs", c.ok ? "text-muted-foreground" : "font-medium text-red-700")}>{c.ok ? "Agrees" : "Issue"}</TableCell>
                    <TableCell className="pr-4 text-xs">{c.reason ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Field</TableHead>
                <TableHead>LC</TableHead>
                <TableHead>Invoice</TableHead>
                <TableHead>Packing list</TableHead>
                <TableHead className="pr-4">Transport doc</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.verification.fields.map((f) => (
                <TableRow key={f.field} className={cn(!f.match && "bg-red-50/70")}>
                  <TableCell className="pl-4 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                      {f.match ? <CheckIcon className="size-3.5 text-emerald-600" aria-label="Match" /> : <XIcon className="size-3.5 text-red-600" aria-label="Mismatch" />}
                      {f.field}
                    </span>
                  </TableCell>
                  {[f.lc, f.invoice, f.packing_list, f.transport_doc].map((v, i) => (
                    <TableCell key={i} className={cn("text-xs", v.startsWith("✗") ? "font-medium text-red-700" : "text-muted-foreground", i === 3 && "pr-4")}>
                      {v}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          )}
          {r.verification.result === "WAIVED" && (
            <p className="px-4 pt-2 text-xs text-amber-800">
              Waived by {ix.user.get(r.verification.waived_by ?? "")?.name}: “{r.verification.waiver_reason}”
            </p>
          )}
        </Section>
      )}

      <Section title="BSW permits & licences" description="FR-JOB-006/007 · one application per agency, tracked to ASYCUDA World">
        {r.permits.length ? (
          <div className="space-y-3">
            {r.permits.map((x) => (
              <PermitCard key={x.id} permit={x} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No agency permit is required for HS {job.hs_code}.</p>
        )}
      </Section>

      <VerifyDialog open={verifyOpen} onOpenChange={setVerifyOpen} job={job} />
    </div>
  )
}

const waiveSchema = z.object({ reason: reason(10) })

function WaiveForm({ jobId }: { jobId: string }) {
  const run = useRun()
  const form = useZodForm(waiveSchema, { reason: "" })
  return (
    <ZForm form={form} className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-start" onSubmit={async (v) => { if (await run((p) => waiveDiscrepancy(jobId, v.reason, p), "Discrepancy waived and logged")) form.reset() }}>
      <ZTextarea name="reason" aria-label="Justification" className="flex-1" inputClassName="min-h-9 bg-background text-foreground" placeholder="Justification, e.g. typo in packing-list marks confirmed by shipper email ref. …" />
      <ZSubmit variant="destructive">Waive discrepancy</ZSubmit>
    </ZForm>
  )
}

const replySchema = z.object({ reply: text("Response", 5, 1000) })

function PermitReply({ permitId }: { permitId: string }) {
  const run = useRun()
  const form = useZodForm(replySchema, { reply: "" })
  return (
    <ZForm form={form} className="flex flex-1 items-start gap-2" onSubmit={async (v) => { if (await run((p) => answerPermitQuery(permitId, v.reply, p), "Response submitted")) form.reset() }}>
      <ZTextarea name="reply" aria-label="Response to the agency" className="flex-1" inputClassName="min-h-9" placeholder="Response to the agency…" />
      <ZSubmit size="sm">Respond</ZSubmit>
    </ZForm>
  )
}

export function PermitCard({ permit: x, showJob }: { permit: BswPermit; showJob?: string }) {
  const run = useRun()
  const notApplied = x.bsw_app_id.startsWith("(")
  return (
    <div className="rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold">{x.agency}</span>
        <span className="font-medium">{x.permit_type}</span>
        {showJob && <Mono className="text-xs text-muted-foreground">{showJob}</Mono>}
        <span className="ml-auto flex items-center gap-2">
          {x.asycuda_transmitted && <StatusBadge value="SENT" tone="green" label="Sent to ASYCUDA" />}
          <StatusBadge value={notApplied ? "NOT_REQUESTED" : x.status} label={notApplied ? "Not applied" : undefined} />
        </span>
      </div>
      <div className="mt-2">
        <KV
          cols={4}
          items={[
            ["BSW application", <Mono key="a">{x.bsw_app_id}</Mono>],
            ["Submitted", notApplied ? "—" : fmtDateTime(x.submitted_at)],
            ["Approved", fmtDateTime(x.approved_at)],
            ["Valid", x.valid_from ? `${fmtDate(x.valid_from)} – ${fmtDate(x.valid_to)}` : "—"],
          ]}
        />
      </div>
      {x.queries.length > 0 && (
        <ul className="mt-3 space-y-1.5 border-t pt-2 text-sm">
          {x.queries.map((q, i) => (
            <li key={i} className={cn("rounded-md px-2 py-1.5", q.from === "Us" ? "ml-8 bg-primary/5" : "mr-8 bg-amber-50")}>
              <span className="text-xs font-medium">{q.from === "Us" ? "Our response" : `${q.from} query`} · {fmtDateTime(q.at)}</span>
              <div>{q.text}</div>
            </li>
          ))}
        </ul>
      )}
      <Can cap="jobs.permit.manage">
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {notApplied && (
            <Button size="sm" onClick={() => run((p) => applyPermit(x.id, p), `Application submitted to ${x.agency} via BSW`)}>
              <SendIcon /> Apply via BSW
            </Button>
          )}
          {x.status === "QUERY" && (
            <PermitReply permitId={x.id} />
          )}
          {x.status === "SUBMITTED" && !notApplied && (
            <Button size="sm" variant="outline" onClick={() => run((p) => simulatePermitApproval(x.id, p), `${x.agency} approved; transmitted to ASYCUDA`)}>
              <BadgeCheckIcon /> Simulate agency approval
            </Button>
          )}
        </div>
      </Can>
    </div>
  )
}

const verifySchema = z
  .object({ items: z.array(z.object({ doc_type: z.string(), label: z.string(), bad: z.boolean(), reason: z.string() })) })
  .superRefine((v, ctx) => {
    v.items.forEach((it, i) => {
      if (it.bad && it.reason.trim().length < 5) ctx.addIssue({ code: "custom", path: ["items", i, "reason"], message: "Describe the issue (at least 5 characters)" })
    })
  })

function VerifyDialog({ open, onOpenChange, job }: { open: boolean; onOpenChange: (o: boolean) => void; job: Job }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">{open && <VerifyForm job={job} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function VerifyForm({ job, onClose }: { job: Job; onClose: () => void }) {
  const db = useDB()
  const run = useRun()
  const docs = db.job_documents.filter((d) => d.job_id === job.id)
  const form = useZodForm(verifySchema, { items: docs.map((d) => ({ doc_type: d.doc_type, label: DOC_LABEL[d.doc_type] ?? d.doc_type, bad: false, reason: "" })) })
  const items = form.watch("items") ?? []
  const bad = items.filter((x) => x.bad).length
  return (
    <>
      <DialogHeader>
        <DialogTitle>Cross-verify {job.job_no}</DialogTitle>
        <DialogDescription>
          Compare the documents with each other (LC ↔ invoice ↔ packing list ↔ transport document). Tick any document with an issue and say what is wrong. A single issue raises DISCREPANCY_OPEN and blocks GD filing.
        </DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-4"
        onSubmit={async (v) => {
          const issues = v.items.filter((x) => x.bad).map((x) => ({ doc_type: x.doc_type, reason: x.reason }))
          if (await run((p) => verifyDocuments(job.id, issues, p), issues.length ? `${issues.length} document issue(s) recorded` : "All documents verified")) onClose()
        }}
      >
        <ul className="divide-y rounded-lg border">
          {items.map((it, i) => (
            <li key={it.doc_type} className={cn("grid gap-2 px-3 py-2.5", it.bad && "bg-red-50/60")}>
              <ZCheckbox name={`items.${i}.bad`} label={<span className="font-medium">{it.label}</span>} />
              {it.bad && (
                <ZInput name={`items.${i}.reason`} label={<>What is wrong?<RequiredMark /></>} placeholder="e.g. Consignee BIN differs from the commercial invoice" autoFocus />
              )}
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit variant={bad ? "destructive" : "default"}>{bad ? `Record ${bad} issue${bad > 1 ? "s" : ""}` : "All documents match"}</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
