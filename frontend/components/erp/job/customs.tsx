"use client"

import Link from "next/link"
import { FileInputIcon, GavelIcon, LandmarkIcon, DoorOpenIcon, CheckIcon, XIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { gdDeadlineState, lodgeGD, recordAssessment, releaseCargo, rtgsWindow } from "@/lib/customs"
import { approveDutyPayment, canFileGD, rejectDutyPayment, requestDutyPayment } from "@/lib/workflow"
import { fmtDateTime, labelize } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Section, KV, Mono, StatusBadge, Money, EmptyState, Callout } from "../ui"
import { Can, useSession } from "../session"
import { useRun } from "../actions"
import { DutyTable } from "../duty-table"
import { Button } from "@/components/ui/button"

export function JobCustoms({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { ownWork } = useSession()
  const gd = db.declarations.find((d) => d.job_id === job.id)
  const payments = db.duty_payments.filter((x) => x.job_id === job.id)
  const passes = db.gate_passes.filter((g) => g.job_id === job.id)
  const now = new Date(nowISO())
  const block = job.direction === "IMPORT" ? canFileGD(db, job) : null
  const arrived = job.direction === "IMPORT" ? job.stage === "ARRIVED" : ["DOCS_VERIFIED", "BOOKED", "STUFFED"].includes(job.stage)

  if (!gd)
    return (
      <div className="space-y-4">
        {block && (
          <Callout
            tone="warning"
            title="GD filing blocked"
            action={block.includes("BSW") ? <Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/jobs/${job.id}?tab=documents`} />}>Open BSW permits</Button> : undefined}
          >
            {block}
          </Callout>
        )}
        <EmptyState title="No Goods Declaration yet">
          {job.direction === "IMPORT" ? "Lodge the GD within 5 working days of unloading (Customs Act 2023 s.82)." : "Lodge the export GD (EX-1) before the gate-in cut-off."}
          {arrived && (
            <Can cap="customs.gd.file">
              <div className="mt-3">
                <Button onClick={() => run((p) => lodgeGD(job.id, p), "GD lodged in ASYCUDA World")} disabled={!!block}>
                  <FileInputIcon /> Lodge GD
                </Button>
              </div>
            </Can>
          )}
        </EmptyState>
      </div>
    )

  const dl = gdDeadlineState(gd, now)
  const rtgs = rtgsWindow(now)
  const active = payments.find((x) => x.status !== "REJECTED")

  return (
    <div className="space-y-4">
      {gd.status === "ASSESSED" && rtgs.closingSoon && <Callout tone="warning" title="RTGS window closes at 16:00 BST">Approve and remit today to avoid an extra day of port rent.</Callout>}
      <div className="grid gap-4 lg:grid-cols-3">
        <Section
          title="Goods Declaration"
          description="Steps 12–13 · ASYCUDA World"
          action={<StatusBadge value={gd.status} />}
          className="lg:col-span-2"
        >
          <KV
            cols={3}
            items={[
              ["C-number", <Mono key="c" className="font-semibold">{gd.c_number}</Mono>],
              ["GD type / CPC", `${gd.gd_type} / ${gd.cpc}`],
              ["Customs office", `${gd.customs_office} (${gd.customs_office_code})`],
              ["Declarant", <Mono key="d">{gd.declarant_code}</Mono>],
              ["Lane", <StatusBadge key="l" value={gd.lane} label={`${labelize(gd.lane)} lane`} />],
              ["ASYCUDA ack", gd.asycuda_ack],
              ["Unloaded", fmtDateTime(gd.unloaded_at)],
              ["Lodged", <span key="lo">{fmtDateTime(gd.lodged_at)} {gd.unloaded_at && <span className="text-xs text-muted-foreground">(working day {dl.day})</span>}</span>],
              ["Assessed", fmtDateTime(gd.assessed_at)],
              ["Out of charge", fmtDateTime(gd.ooc_at)],
              ["BSW permits", gd.bsw_clp_codes.length ? gd.bsw_clp_codes.join(", ") : "—"],
              ["Provisional", gd.provisional ? `Yes, finalise by ${gd.provisional_due}` : "No"],
            ]}
          />
          {gd.queries.length > 0 && (
            <ul className="mt-3 space-y-2 border-t pt-3 text-sm">
              {gd.queries.map((q, i) => (
                <li key={i} className="rounded-md bg-amber-50 p-2">
                  <div className="text-xs font-medium">{q.by} · {fmtDateTime(q.at)}</div>
                  <div>{q.text}</div>
                  {q.response && <div className="mt-1 text-xs text-muted-foreground">Response: {q.response}</div>}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {gd.status === "LODGED" && (
              <Can cap="customs.gd.file">
                <Button size="sm" variant="outline" onClick={() => run((p) => recordAssessment(gd.id, p), "Assessment notice recorded")}>
                  <GavelIcon /> Record assessment
                </Button>
              </Can>
            )}
            {gd.status === "ASSESSED" && !active && (
              <Can cap="customs.duty_payment.request">
                <Button size="sm" onClick={() => run((p) => requestDutyPayment(gd.id, p), "Duty payment raised for approval")}>
                  <LandmarkIcon /> Request duty payment
                </Button>
              </Can>
            )}
            {gd.status === "PAID" && (
              <Can cap="customs.gate_pass.manage">
                <Button size="sm" onClick={() => run((p) => releaseCargo(gd.id, p), "Out of charge · DO and gate pass issued")}>
                  <DoorOpenIcon /> Record OOC, DO & gate pass
                </Button>
              </Can>
            )}
          </div>
        </Section>
        <Section title="Release" description="Steps 15–16">
          <KV
            cols={1}
            items={[
              ["Delivery order", gd.delivery_order ? <Mono key="do">{gd.delivery_order.do_no}</Mono> : "—"],
              ["DO valid until", fmtDateTime(gd.delivery_order?.valid_until)],
              ["DO charges", gd.delivery_order ? <Money key="dc" value={gd.delivery_order.charges_bdt} /> : "—"],
              ...passes.map((g) => [`Gate pass ${g.gp_no}`, <span key={g.id} className="inline-flex items-center gap-2"><StatusBadge value={g.status} /> {g.gate_out_at ? `out ${fmtDateTime(g.gate_out_at)}` : ""}</span>] as [string, React.ReactNode]),
            ]}
          />
          <Link href="/customs/demurrage" className="mt-3 inline-block text-xs text-primary hover:underline">Demurrage & detention clocks →</Link>
        </Section>
      </div>

      {gd.duty && (
        <Section title="Duty assessment" description="Six-layer cascade · BigInt paisa, ROUND_HALF_UP" contentClassName="px-0">
          <DutyTable r={gd.duty} />
        </Section>
      )}

      {payments.length > 0 && (
        <Section title="Duty payments" description={`Maker-checker (SOD-03) · RTGS ${rtgs.label}`}>
          <div className="space-y-3">
            {payments.map((x) => (
              <div key={x.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Mono className="font-semibold">{x.dp_no}</Mono>
                  <Money value={x.amount_bdt} className="font-medium" />
                  <span className="text-xs text-muted-foreground">{labelize(x.method)} · {x.bank}</span>
                  <span className="ml-auto"><StatusBadge value={x.status} /></span>
                </div>
                <div className="mt-2">
                  <KV
                    cols={4}
                    items={[
                      ["Requested", `${ix.user.get(x.requested_by)?.name} · ${fmtDateTime(x.requested_at)}`],
                      ["Approved", x.approved_by ? `${ix.user.get(x.approved_by)?.name} · ${fmtDateTime(x.approved_at)}` : "—"],
                      ["RTGS ref", <Mono key="r">{x.rtgs_ref ?? "—"}</Mono>],
                      ["GL posted", x.gl_posted ? "Yes" : "No"],
                    ]}
                  />
                </div>
                {x.status === "REQUESTED" && (
                  <Can cap="customs.duty_payment.approve">
                    <div className="mt-3 flex items-center gap-2">
                      <Button size="sm" onClick={() => run((p) => approveDutyPayment(x.id, p), "Duty paid via RTGS")} disabled={ownWork(x.requested_by)}>
                        <CheckIcon /> Approve & remit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => run((p) => rejectDutyPayment(x.id, p), "Duty payment rejected")}>
                        <XIcon /> Reject
                      </Button>
                      {ownWork(x.requested_by) && <span className="text-xs text-muted-foreground">You raised this request, so you can’t approve it (SOD-03).</span>}
                    </div>
                  </Can>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}
