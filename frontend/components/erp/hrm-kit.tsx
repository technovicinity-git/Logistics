"use client"

/* Shared building blocks for the HRM pages. */
import { useState, type ReactNode } from "react"
import { CheckIcon, Trash2Icon, Undo2Icon, XIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { cancelRequest, decideRequest } from "@/lib/hrm"
import { fmtDateTime } from "@/lib/format"
import type { RequestStatus } from "@/lib/hrm-types"
import type { Problem } from "@/lib/workflow"
import type { EffectivePermissions } from "@/lib/rbac"
import { useRun } from "@/components/erp/actions"
import { Can, Guard } from "@/components/erp/session"
import { Mono, StatusBadge } from "@/components/erp/ui"
import { useZodForm, ZCombobox, ZForm, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function HrmPage({ children }: { children: ReactNode }) {
  return <Guard cap="hr.view">{children}</Guard>
}

/** Searchable picker of active employees (value = employee id). */
export function EmployeePicker({ name = "employee_id", label = "Employee", types }: { name?: string; label?: string; types?: string[] }) {
  const db = useDB()
  const opts = db.employees
    .filter((e) => e.status === "ACTIVE" && (!types || types.includes(e.type)))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ value: e.id, label: `${e.name} · ${e.emp_no}` }))
  return <ZCombobox name={name} label={label} placeholder="Search employees…" emptyText="No employee matches" options={opts} />
}

/** Name + EMP number cell. */
export function EmpCell({ id }: { id: string }) {
  const ix = useIndex()
  const e = ix.employee.get(id)
  return (
    <>
      <span className="font-medium">{e?.name ?? "—"}</span>
      <Mono className="block text-[11px] text-muted-foreground">{e?.emp_no}{e ? ` · ${e.department}` : ""}</Mono>
    </>
  )
}

/** A dialog whose body (the form) mounts only while open, so every opening starts fresh. */
export function FormDialog({ open, onOpenChange, title, description, wide, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: ReactNode; description?: ReactNode; wide?: boolean; children: (close: () => void) => ReactNode }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={wide ? "max-h-[90vh] overflow-y-auto sm:max-w-2xl" : "max-h-[90vh] overflow-y-auto sm:max-w-lg"}>
        {open && (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              {description && <DialogDescription>{description}</DialogDescription>}
            </DialogHeader>
            {children(() => onOpenChange(false))}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

export const REQUEST_TONE = { PENDING: "amber", APPROVED: "green", REJECTED: "red", PAID: "blue", CLOSED: "gray" } as const

type ReqKey = "hr_leaves" | "hr_overtime" | "hr_expenses" | "hr_loans"

/** Status + Approve / Reject (with reason) / Withdraw for a pending request; decision details after. */
export function DecisionCell({ table, row }: { table: ReqKey; row: { id: string; status: RequestStatus | "PAID" | "CLOSED"; decided_by: string | null; decided_at: string | null; decision_note: string | null } }) {
  const ix = useIndex()
  const run = useRun()
  const [rejecting, setRejecting] = useState(false)
  if (row.status !== "PENDING")
    return (
      <span className="text-xs">
        <StatusBadge value={row.status} tone={REQUEST_TONE[row.status]} />
        {row.decided_at && <span className="mt-0.5 block text-muted-foreground">{ix.user.get(row.decided_by ?? "")?.name ?? "—"} · {fmtDateTime(row.decided_at)}</span>}
        {row.decision_note && <span className="block max-w-56 truncate text-muted-foreground" title={row.decision_note}>“{row.decision_note}”</span>}
      </span>
    )
  return (
    <span className="flex flex-wrap items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <StatusBadge value="PENDING" tone="amber" />
      <Can cap="hr.manage">
        <Button size="xs" onClick={() => run((p) => decideRequest(table, row.id, true, "", p), "Approved")}><CheckIcon /> Approve</Button>
        <Button size="xs" variant="outline" onClick={() => setRejecting(true)}><XIcon /> Reject</Button>
        <Button size="xs" variant="ghost" title="Withdraw the request" onClick={() => run((p) => cancelRequest(table, row.id, p), "Request withdrawn")}><Undo2Icon /></Button>
      </Can>
      <FormDialog open={rejecting} onOpenChange={setRejecting} title="Reject request" description="The reason is shown to the employee and kept in the audit log.">
        {(close) => <RejectForm onReject={(note) => run((p) => decideRequest(table, row.id, false, note, p), "Rejected")} close={close} />}
      </FormDialog>
    </span>
  )
}

const rejectSchema = z.object({ note: z.string().trim().min(5, "Give the reason (at least 5 characters)").max(300, "At most 300 characters") })

function RejectForm({ onReject, close }: { onReject: (note: string) => Promise<boolean>; close: () => void }) {
  const form = useZodForm(rejectSchema, { note: "" })
  return (
    <ZForm form={form} className="grid gap-3" onSubmit={async (v) => { if (await onReject(v.note)) close() }}>
      <ZTextarea name="note" label="Reason" placeholder="e.g. Peak shipping week — please choose other dates" autoFocus />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit variant="destructive">Reject</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

/** Small trash button with a confirm dialog. */
export function DeleteButton({ what, action, label = "Delete" }: { what: string; action: (p: EffectivePermissions) => Problem | null; label?: string }) {
  const run = useRun()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="xs" variant="ghost" className="text-destructive" aria-label={`${label} ${what}`} onClick={(e) => { e.stopPropagation(); setOpen(true) }}><Trash2Icon /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{label} {what}?</DialogTitle>
            <DialogDescription>This can’t be undone. The change is written to the audit log.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>No, keep it</Button>
            <Button variant="destructive" onClick={async () => { if (await run(action, `${what} deleted`)) setOpen(false) }}>Yes, {label.toLowerCase()}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
