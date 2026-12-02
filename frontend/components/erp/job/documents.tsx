"use client"

import { useState } from "react"
import { CheckIcon, FileUpIcon, ScanSearchIcon, XIcon, SendIcon, BadgeCheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { DOC_LABEL, jobReadiness, uploadDocument, verifyDocuments, applyPermit, answerPermitQuery, simulatePermitApproval } from "@/lib/jobs"
import { canFileGD, waiveDiscrepancy } from "@/lib/workflow"
import { fmtDateTime, fmtDate } from "@/lib/format"
import type { Job, BswPermit } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Section, StatusBadge, Mono, Callout, KV } from "../ui"
import { Can } from "../session"
import { useRun } from "../actions"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function JobDocuments({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const r = jobReadiness(db, job)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [waive, setWaive] = useState("")
  const gdBlock = job.direction === "IMPORT" ? canFileGD(db, job) : null

  return (
    <div className="space-y-4">
      {job.discrepancy_open && (
        <Callout tone="critical" title="DISCREPANCY_OPEN: Goods Declaration filing is blocked">
          {r.verification?.discrepancy_count} field(s) don’t agree across the LC, invoice, packing list and transport document. Get amended documents from the shipper, or a Compliance Officer can waive with a documented justification (FR-JOB-005).
          <Can cap="jobs.discrepancy.waive">
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Textarea value={waive} onChange={(e) => setWaive(e.target.value)} placeholder="Justification, e.g. typo in packing-list marks confirmed by shipper email ref. …" className="min-h-9 bg-white text-foreground" />
              <Button variant="destructive" onClick={async () => (await run((p) => waiveDiscrepancy(job.id, waive, p), "Discrepancy waived and logged")) && setWaive("")}>
                Waive discrepancy
              </Button>
            </div>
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
                <TableCell className="max-w-52 truncate text-xs text-muted-foreground">{d.file_name ? `${d.file_name} · ${d.size_kb} KB` : "—"}</TableCell>
                <TableCell className="tabular">{d.version || "—"}</TableCell>
                <TableCell><Mono className="text-[11px] text-muted-foreground">{d.sha256 ? `${d.sha256.slice(0, 10)}…` : "—"}</Mono></TableCell>
                <TableCell><StatusBadge value={d.scan_status} /></TableCell>
                <TableCell className="text-xs whitespace-nowrap">{d.uploaded_at ? `${fmtDate(d.uploaded_at)} · ${ix.user.get(d.uploaded_by ?? "")?.name ?? "Portal"}` : "—"}</TableCell>
                <TableCell><StatusBadge value={d.status} /></TableCell>
                <TableCell className="pr-4 text-right">
                  <Can cap="jobs.document.upload">
                    <Button
                      size="sm"
                      variant={d.status === "MISSING" ? "default" : "ghost"}
                      onClick={() => run((p) => uploadDocument(d.id, `${job.job_no}_${d.doc_type}_v${d.version + 1}.pdf`, 180 + Math.floor(Math.random() * 900), p), `${DOC_LABEL[d.doc_type]} uploaded, scanned clean`)}
                    >
                      <FileUpIcon /> {d.status === "MISSING" ? "Upload" : "New version"}
                    </Button>
                  </Can>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="px-4 pt-2 text-xs text-muted-foreground">Files go to encrypted object storage after a malware scan; superseded versions stay in the vault (append-only).</p>
      </Section>

      {r.verification && (
        <Section
          title="Cross-verification matrix"
          description={`Verified ${fmtDateTime(r.verification.verified_at)} by ${ix.user.get(r.verification.verified_by)?.name ?? "—"}`}
          action={<StatusBadge value={r.verification.result} />}
          contentClassName="px-0"
        >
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

export function PermitCard({ permit: x, showJob }: { permit: BswPermit; showJob?: string }) {
  const run = useRun()
  const [reply, setReply] = useState("")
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
            <>
              <Textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Response to the agency…" className="min-h-9 flex-1" />
              <Button size="sm" onClick={async () => (await run((p) => answerPermitQuery(x.id, reply, p), "Response submitted")) && setReply("")}>
                Respond
              </Button>
            </>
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

const VERIFY_FIELDS = ["Consignee BIN", "Total FOB / CIF value", "HS code", "Quantity / packages", "Gross / net weight", "Marks & numbers"]

function VerifyDialog({ open, onOpenChange, job }: { open: boolean; onOpenChange: (o: boolean) => void; job: Job }) {
  const run = useRun()
  const [bad, setBad] = useState<string[]>([])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cross-verify {job.job_no}</DialogTitle>
          <DialogDescription>Compare LC ↔ commercial invoice ↔ packing list ↔ transport document. Tick any field that doesn’t agree; a single mismatch raises DISCREPANCY_OPEN and blocks GD filing.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {VERIFY_FIELDS.map((f) => (
            <label key={f} className="flex items-center gap-2 text-sm">
              <Checkbox checked={bad.includes(f)} onCheckedChange={(c) => setBad((b) => (c ? [...b, f] : b.filter((x) => x !== f)))} />
              {f} differs
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant={bad.length ? "destructive" : "default"}
            onClick={async () => {
              if (await run((p) => verifyDocuments(job.id, bad, p), bad.length ? "Discrepancy recorded" : "All documents verified")) {
                onOpenChange(false)
                setBad([])
              }
            }}
          >
            {bad.length ? `Record ${bad.length} discrepanc${bad.length > 1 ? "ies" : "y"}` : "All fields match"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
