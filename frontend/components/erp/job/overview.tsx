"use client"

import Link from "next/link"
import { useMemo } from "react"
import { CheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { computeAlerts } from "@/lib/alerts"
import { STAGE_PHASE } from "@/lib/kpi"
import { reference } from "@/lib/seed"
import { fmtDateTime, fmtDate, num, usd, labelize, MODE_LABEL } from "@/lib/format"
import type { Job } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Section, KV, Mono, Callout, StatusBadge } from "../ui"
import { Button } from "@/components/ui/button"

/** What the next owner should do, by stage (drives the "next action" callout). */
const NEXT: Partial<Record<Job["stage"], { text: string; tab: string; cta: string }>> = {
  OPENED: { text: "Collect the shipping documents on the checklist.", tab: "documents", cta: "Open checklist" },
  DOCS_PENDING: { text: "Finish uploads, then run the four-way cross-verification.", tab: "documents", cta: "Verify documents" },
  DOCS_VERIFIED: { text: "Book space with the carrier and confirm cut-offs.", tab: "freight", cta: "Freight" },
  BOOKED: { text: "Stuff, seal and capture VGM before the cut-off.", tab: "freight", cta: "Freight" },
  STUFFED: { text: "Confirm loading and issue B/L / AWB.", tab: "freight", cta: "Freight" },
  IN_TRANSIT: { text: "Track milestones; request pre-arrival funds before ETA.", tab: "freight", cta: "Tracking" },
  ARRIVED: { text: "Match the IGM and lodge the Goods Declaration before day 5.", tab: "customs", cta: "Customs" },
  GD_FILED: { text: "Answer assessment queries; prepare for examination.", tab: "customs", cta: "Customs" },
  ASSESSED: { text: "Raise the duty payment for maker-checker approval.", tab: "customs", cta: "Duty payment" },
  DUTY_PAID: { text: "Collect DO and gate pass; release cargo.", tab: "customs", cta: "Release" },
  RELEASED: { text: "Dispatch transport before free time runs out.", tab: "transport", cta: "Transport" },
  IN_DELIVERY: { text: "Capture e-POD at the consignee.", tab: "transport", cta: "Transport" },
  DELIVERED: { text: "Prepare the Mushak 6.3 split invoice.", tab: "finance", cta: "Billing" },
  SHIPPED: { text: "Prepare the Mushak 6.3 split invoice.", tab: "finance", cta: "Billing" },
  BILLED: { text: "Collect payment, settle vendor bills, then request closing.", tab: "finance", cta: "Closing" },
}

export function JobOverview({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const alerts = useMemo(() => computeAlerts(db, ix, new Set([job.id])).filter((a) => a.job_id === job.id), [db, ix, job.id])
  const phase = STAGE_PHASE[job.stage]
  const { phases, steps } = reference.process
  const dutyPending = db.duty_payments.some((x) => x.job_id === job.id && x.status === "REQUESTED")
  const closeRequested = !!db.job_costs.find((c) => c.job_id === job.id)?.close_requested_at
  const next =
    job.status !== "ACTIVE"
      ? undefined
      : job.stage === "ASSESSED" && dutyPending
        ? { text: "Duty payment is waiting for an approver (maker-checker, SOD-03).", tab: "customs", cta: "Duty payment" }
        : job.stage === "BILLED" && closeRequested
          ? { text: "Close requested: the Finance Controller locks the job once every closing check passes.", tab: "finance", cta: "Closing" }
          : NEXT[job.stage]
  const phaseSteps = steps.filter((s) => s.phase === phase)

  return (
    <div className="space-y-4">
      {next && (
        <Callout tone="info" title={`Next: ${next.text}`} action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/jobs/${job.id}?tab=${next.tab}`} />}>{next.cta}</Button>} />
      )}
      {alerts.map((a) => (
        <Callout key={a.id} tone={a.severity === "critical" ? "critical" : a.severity === "warning" ? "warning" : "info"} title={a.title}>
          {a.detail} <span className="opacity-70">({a.rule})</span>
        </Callout>
      ))}

      <Section title="Lifecycle" description="8 phases · 35 steps (SRS §1.4)">
        <ol className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
          {phases.map((p) => {
            const skipped = p.phase === 6 && !job.enable_warehousing
            const done = job.status === "CLOSED" || p.phase < phase || (p.phase === 8 && false)
            const current = p.phase === phase && job.status === "ACTIVE"
            return (
              <li
                key={p.phase}
                className={cn(
                  "rounded-lg border p-2.5 text-xs",
                  done && "border-emerald-200 bg-emerald-50/60",
                  current && "border-primary bg-primary/5 ring-1 ring-primary",
                  skipped && "border-dashed opacity-50",
                )}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <span className={cn("flex size-5 items-center justify-center rounded-full text-[10px]", done ? "bg-emerald-600 text-white" : current ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>
                    {done ? <CheckIcon className="size-3" /> : p.phase}
                  </span>
                  Phase {p.phase}
                </div>
                <div className="mt-1 leading-snug text-muted-foreground">{p.name}</div>
                <div className="mt-1 text-[11px] text-muted-foreground tabular">
                  Steps {p.steps[0]}–{p.steps[1]} {skipped && "· not used"}
                </div>
              </li>
            )
          })}
        </ol>
        {job.status === "ACTIVE" && (
          <div className="mt-4">
            <div className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">Phase {phase} steps</div>
            <ol className="space-y-1.5">
              {phaseSteps.map((s) => {
                const done = s.step < job.step
                const cur = s.step === job.step
                return (
                  <li key={s.step} className={cn("flex items-start gap-3 rounded-md px-2 py-1.5 text-sm", cur && "bg-primary/5")}>
                    <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold", done ? "bg-emerald-600 text-white" : cur ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>
                      {done ? <CheckIcon className="size-3" /> : s.step}
                    </span>
                    <span className="flex-1">
                      <span className={cn("font-medium", !done && !cur && "text-muted-foreground")}>{s.name}</span>
                      <span className="block text-xs text-muted-foreground">{s.owner} → {s.output}</span>
                    </span>
                    {cur && <StatusBadge value="CURRENT" tone="blue" label="Current" />}
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </Section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Shipment" className="lg:col-span-2">
          <KV
            cols={3}
            items={[
              ["Direction / mode", `${labelize(job.direction)} · ${MODE_LABEL[job.mode]}`],
              ["Incoterm", job.incoterm],
              ["Port", placeName(ix, job.port_code)],
              ["Origin", `${placeName(ix, job.origin)} (${job.origin})`],
              ["Destination", `${placeName(ix, job.destination)} (${job.destination})`],
              ["Carrier", ix.party.get(job.carrier_id ?? "")?.name ?? "—"],
              [job.transport_doc_type === "AWB" ? "AWB" : job.transport_doc_type === "BL" ? "B/L" : "Challan", <Mono key="t">{job.transport_doc_no ?? "—"}</Mono>],
              ["ETD", fmtDateTime(job.etd)],
              ["ETA", fmtDateTime(job.eta)],
              ["HS code", <Mono key="h">{job.hs_code}</Mono>],
              ["Packages / weight", `${num(job.packages)} · ${num(job.gross_weight_kg)} kg`],
              ["Volume", `${num(job.volume_cbm, 2)} CBM`],
              ["Cargo value", usd(job.cargo_value_usd)],
              ["Importer class", labelize(job.importer_class)],
              ["Services", job.service_lines.map(labelize).join(", ")],
            ]}
          />
        </Section>
        <Section title="Ownership">
          <KV
            cols={1}
            items={[
              ["Operations", ix.user.get(job.assigned.ops)?.name],
              ["Documentation", ix.user.get(job.assigned.docs)?.name],
              ["C&F agent", ix.user.get(job.assigned.cnf)?.name],
              ["Transport", ix.user.get(job.assigned.transport)?.name],
              ["Accounts", ix.user.get(job.assigned.accounts)?.name],
              ["Sales", ix.user.get(job.assigned.sales)?.name],
              ["Opened", `${fmtDate(job.opened_at)} by ${ix.user.get(job.opened_by)?.name ?? "—"}`],
              ["Work order", job.work_order_no ?? "—"],
              ["Quotation", <Link key="q" className="text-primary hover:underline" href={`/crm/quotations/${job.quotation_id}`}>{db.quotations.find((q) => q.id === job.quotation_id)?.qt_no ?? "—"}</Link>],
            ]}
          />
        </Section>
      </div>
    </div>
  )
}
