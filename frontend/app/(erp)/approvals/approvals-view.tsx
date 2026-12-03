"use client"

import Link from "next/link"
import { ROLES_ENFORCED } from "@/lib/access-mode"
import { useMemo, useState } from "react"
import { CheckIcon, ExternalLinkIcon, ShieldAlertIcon, XIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { pendingApprovals, type ApprovalItem } from "@/lib/workflow"
import { STEP_UP_THRESHOLD_BDT } from "@/lib/rbac"
import { fmtDateTime, relative } from "@/lib/format"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Stat, Money, EmptyState } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

export function ApprovalsView() {
  return (
    <Guard>
      <Inbox />
    </Guard>
  )
}

function Inbox() {
  const db = useDB()
  const ids = useScopedJobIds()
  const { can, ownWork, actsAs } = useSession()
  const [kind, setKind] = useState("")
  const all = useMemo(() => pendingApprovals(db, ids), [db, ids])
  const isPayrollApprover = actsAs("finance_controller", "management")
  const mayAct = (a: ApprovalItem) => (a.kind === "Payroll disbursement" ? isPayrollApprover : can(a.cap))
  const mine = all.filter(mayAct)
  const raised = all.filter((a) => ownWork(a.maker) && !mine.includes(a))
  const kinds = [...new Set(mine.map((a) => a.kind))]
  const shown = mine.filter((a) => !kind || a.kind === kind)
  const total = mine.reduce((s, a) => s + (a.amount ?? 0), 0)

  return (
    <>
      <PageHeader
        title="Approvals inbox"
        description={
          ROLES_ENFORCED
            ? "Everything waiting on a checker you can act for, across all modules. Items you raised yourself are shown but locked: segregation-of-duties rules SOD-01 to SOD-08 stop makers approving their own work, and amounts above ৳5,00,000 need step-up MFA."
            : "Everything waiting for approval, across all modules. As Super Admin you can approve all of it; amounts above ৳5,00,000 still need step-up MFA. Maker-checker rules (SOD-01 to SOD-08) will be enforced by the backend."
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Waiting for you" value={mine.length} tone={mine.length ? "warning" : "good"} />
        <Stat label="Value in queue" value={<Money value={total} short />} />
        <Stat label="Need step-up MFA" value={mine.filter((a) => (a.amount ?? 0) > STEP_UP_THRESHOLD_BDT).length} />
        <Stat label="Raised by you, with others" value={raised.length} />
      </div>
      {kinds.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter by type">
          <Button size="xs" variant={kind === "" ? "default" : "outline"} onClick={() => setKind("")}>All ({mine.length})</Button>
          {kinds.map((k) => <Button key={k} size="xs" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>{k} ({mine.filter((a) => a.kind === k).length})</Button>)}
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState title="Nothing waiting for you">Approvals for your role will appear here as soon as someone submits them.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {shown.map((a) => <Item key={a.id} a={a} />)}
        </ul>
      )}
      {raised.length > 0 && (
        <Section title="Raised by you" description="Waiting for another approver" className="mt-6">
          <ul className="divide-y text-sm">
            {raised.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
                <StatusBadge value={a.rule} tone="violet" label={a.rule} />
                <span>{a.title}</span>
                <span className="text-xs text-muted-foreground">{a.kind}</span>
                {a.amount != null && <span className="ml-auto"><Money value={a.amount} /></span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

function Item({ a }: { a: ApprovalItem }) {
  const ix = useIndex()
  const run = useRun()
  const { ownWork } = useSession()
  const own = ownWork(a.maker)
  const big = (a.amount ?? 0) > STEP_UP_THRESHOLD_BDT
  return (
    <li className={cn("rounded-xl border bg-card p-4 shadow-xs", own && "opacity-75")}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <StatusBadge value={a.kind} tone="blue" label={a.kind} />
            <StatusBadge value={a.rule} tone="violet" label={a.rule} />
            {big && <span className="inline-flex items-center gap-1 text-amber-700"><ShieldAlertIcon className="size-3.5" /> step-up MFA</span>}
          </div>
          <div className="mt-1.5 font-medium">{a.title}</div>
          <div className="text-sm text-muted-foreground">{a.detail}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            Raised by {a.maker ? ix.user.get(a.maker)?.name ?? "—" : "system"}{a.at ? ` · ${relative(a.at)} (${fmtDateTime(a.at)})` : ""}
          </div>
        </div>
        {a.amount != null && <Money value={a.amount} className="text-lg font-semibold" />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {own ? (
          <span className="text-xs font-medium text-amber-800">You raised this, so someone else must approve it ({a.rule}).</span>
        ) : (
          <>
            <Button size="sm" onClick={() => run(a.approve, `${a.kind} approved`)}><CheckIcon /> Approve</Button>
            {a.reject && <Button size="sm" variant="outline" onClick={() => run(a.reject!, `${a.kind} rejected`)}><XIcon /> Reject</Button>}
          </>
        )}
        <Button size="sm" variant="ghost" className="ml-auto" nativeButton={false} render={<Link href={a.href} />}>Open <ExternalLinkIcon /></Button>
      </div>
    </li>
  )
}
