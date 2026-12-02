"use client"

import { useMemo } from "react"
import { CheckIcon, XIcon, ShieldCheckIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { rtgsWindow } from "@/lib/customs"
import { approveDutyPayment, rejectDutyPayment } from "@/lib/workflow"
import { STEP_UP_THRESHOLD_BDT } from "@/lib/rbac"
import { fmtDateTime, labelize } from "@/lib/format"
import type { DutyPayment } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Section, KV, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function DutyPaymentsView() {
  return (
    <Guard cap="customs.view" module="M4">
      <Payments />
    </Guard>
  )
}

function Payments() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const { perms } = useSession()
  const rows = useMemo(() => db.duty_payments.filter((d) => ids.has(d.job_id)), [db.duty_payments, ids])
  const pending = rows.filter((r) => r.status === "REQUESTED")
  const w = rtgsWindow(new Date(nowISO()))
  const columns: Column<DutyPayment>[] = [
    { key: "no", header: "Payment", cell: (r) => <Mono className="font-medium">{r.dp_no}</Mono>, value: (r) => r.dp_no },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "c", header: "C-number", cell: (r) => <Mono className="text-xs">{r.bundle.reg_number}</Mono>, value: (r) => r.bundle.reg_number },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.amount_bdt} />, value: (r) => r.amount_bdt },
    { key: "m", header: "Method", cell: (r) => labelize(r.method), value: (r) => r.method },
    { key: "req", header: "Requested", cell: (r) => <span className="text-xs">{ix.user.get(r.requested_by)?.name} · {fmtDateTime(r.requested_at)}</span>, value: (r) => r.requested_at },
    { key: "app", header: "Approved", cell: (r) => <span className="text-xs">{r.approved_by ? `${ix.user.get(r.approved_by)?.name} · ${fmtDateTime(r.approved_at)}` : "—"}</span>, value: (r) => r.approved_at },
    { key: "ref", header: "RTGS ref", cell: (r) => <Mono className="text-xs">{r.rtgs_ref ?? "—"}</Mono>, value: (r) => r.rtgs_ref },
    { key: "gl", header: "GL", cell: (r) => (r.gl_posted ? "Posted" : "—"), value: (r) => String(r.gl_posted) },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M4 · Customs"
        steps="Step 14"
        title="Duty payments (RTGS)"
        description="The C&F agent raises the payment from the assessment; the Finance Controller approves and remits through the bank’s RTGS gateway with the customs payment bundle (office, year, C-number, declarant, amount, mobile). Disbursements above ৳5 lakh need step-up MFA (FR-CUS-005/006, SOD-03, RBAC-008)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Awaiting approval" value={pending.length} tone={pending.length ? "warning" : "default"} />
        <Stat label="Pending value" value={<Money value={pending.reduce((s, r) => s + r.amount_bdt, 0)} short />} />
        <Stat label="RTGS window" value={w.open ? "Open" : "Closed"} hint={w.label} tone={w.open ? (w.closingSoon ? "warning" : "good") : "default"} />
        <Stat label="Paid this month" value={<Money value={rows.filter((r) => r.status === "PAID" && (r.approved_at ?? "").startsWith("2026-12")).reduce((s, r) => s + r.amount_bdt, 0)} short />} />
      </div>
      {pending.length > 0 && (
        <Section title="Approval queue" description="Maker-checker · the requester can never approve their own payment" className="mb-4">
          <div className="space-y-3">
            {pending.map((x) => {
              const own = perms?.user.id === x.requested_by
              const over = x.amount_bdt > (perms?.user.max_approval_amount_bdt ?? 0)
              return (
                <div key={x.id} className="rounded-lg border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Mono className="font-semibold">{x.dp_no}</Mono>
                    <Money value={x.amount_bdt} className="text-base font-semibold" />
                    <span className="text-xs text-muted-foreground">{ix.job.get(x.job_id)?.job_no} · {ix.party.get(ix.job.get(x.job_id)?.customer_id ?? "")?.name}</span>
                    {x.amount_bdt > STEP_UP_THRESHOLD_BDT && <StatusBadge value="MFA" tone="violet" label="Step-up MFA" />}
                  </div>
                  <div className="mt-2">
                    <KV
                      cols={4}
                      items={[
                        ["Customs office", x.bundle.customs_office_code],
                        ["Reg. year / C-number", `${x.bundle.reg_year} / ${x.bundle.reg_number}`],
                        ["Declarant", x.bundle.declarant_code],
                        ["SMS to", x.bundle.mobile],
                        ["Bank", x.bank],
                        ["Requested by", ix.user.get(x.requested_by)?.name],
                        ["Requested at", fmtDateTime(x.requested_at)],
                        ["Assessed", <Money key="a" value={x.bundle.assessed_amount} />],
                      ]}
                    />
                  </div>
                  <Can cap="customs.duty_payment.approve" fallback={<p className="mt-2 text-xs text-muted-foreground">Waiting for the Finance Controller.</p>}>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button size="sm" disabled={own || !w.open} onClick={() => run((p) => approveDutyPayment(x.id, p), "Duty remitted via RTGS; GL posted")}>
                        {x.amount_bdt > STEP_UP_THRESHOLD_BDT ? <ShieldCheckIcon /> : <CheckIcon />} Approve & remit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => run((p) => rejectDutyPayment(x.id, p), "Payment rejected")}>
                        <XIcon /> Reject
                      </Button>
                      {own && <span className="text-xs text-muted-foreground">You raised this, so you can’t approve it (SOD-03).</span>}
                      {over && <span className="text-xs text-red-700">Above your approval ceiling: escalate.</span>}
                      {!w.open && <span className="text-xs text-muted-foreground">RTGS window {w.label.toLowerCase()}.</span>}
                    </div>
                  </Can>
                </div>
              )
            })}
          </div>
        </Section>
      )}
      {w.closingSoon && <div className="mb-4"><Callout tone="warning" title="RTGS closes at 16:00 BST">Approve today’s payments now to avoid another day of port rent.</Callout></div>}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=customs`}
        search={(r) => `${r.dp_no} ${r.bundle.reg_number} ${ix.job.get(r.job_id)?.job_no} ${r.rtgs_ref ?? ""}`}
        filters={[{ key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status }]}
        exportName="duty-payments"
      />
    </>
  )
}
