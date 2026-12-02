"use client"

import { CheckCircle2Icon, XCircleIcon } from "lucide-react"
import type { GateCheck } from "@/lib/crm"
import { Section, StatusBadge } from "./ui"

/** FR-CRM-007 checklist, shown wherever a job could be opened for a customer. */
export function CreditGatePanel({ checks, ok, status, action }: { checks: GateCheck[]; ok: boolean; status?: string; action?: React.ReactNode }) {
  return (
    <Section
      title="Credit & KYC gate"
      description="FR-CRM-007 · checked before a job can be opened"
      action={<StatusBadge value={status ?? (ok ? "PASSED" : "BLOCKED")} />}
    >
      <ul className="space-y-1.5 text-sm">
        {checks.map((c) => (
          <li key={c.label} className="flex items-start gap-2">
            {c.ok ? <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-label="Pass" /> : <XCircleIcon className="mt-0.5 size-4 shrink-0 text-red-600" aria-label="Fail" />}
            <span className="flex-1">{c.label}</span>
            <span className="text-right text-xs text-muted-foreground tabular">{c.detail}</span>
          </li>
        ))}
      </ul>
      {action && <div className="mt-3 border-t pt-3">{action}</div>}
    </Section>
  )
}
