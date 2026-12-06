"use client"

import { useState } from "react"
import { PlusIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { LEAVE_TYPES, leaveBalance, requestLeave } from "@/lib/hrm"
import type { HrLeave, LeaveType } from "@/lib/hrm-types"
import { fmtDate } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { PageHeader, Section, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DecisionCell, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { isoDate, pick, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"

export function LeavesView() {
  return (
    <HrmPage>
      <Leaves />
    </HrmPage>
  )
}

const typeLabel = (t: LeaveType) => LEAVE_TYPES.find((x) => x.type === t)?.label ?? t

function Leaves() {
  const db = useDB()
  const ix = useIndex()
  const [adding, setAdding] = useState(false)
  const today = nowISO().slice(0, 10)
  const rows = [...db.hr_leaves].sort((a, b) => b.requested_at.localeCompare(a.requested_at))
  const onLeave = rows.filter((l) => l.status === "APPROVED" && l.from <= today && today <= l.to)
  const staff = db.employees.filter((e) => e.status === "ACTIVE").sort((a, b) => a.name.localeCompare(b.name))
  const [who, setWho] = useState(staff[0]?.id ?? "")
  const bal = who ? leaveBalance(db, who, today.slice(0, 4)) : []

  const columns: Column<HrLeave>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "type", header: "Type", cell: (r) => typeLabel(r.type), value: (r) => r.type },
    { key: "dates", header: "Dates", cell: (r) => <span className="text-xs">{fmtDate(r.from)}{r.to !== r.from ? ` → ${fmtDate(r.to)}` : ""}</span>, value: (r) => r.from },
    { key: "days", header: "Days", align: "right", cell: (r) => r.days, value: (r) => r.days },
    { key: "reason", header: "Reason", cell: (r) => <span className="block max-w-56 truncate text-xs" title={r.reason}>{r.reason}</span>, value: (r) => r.reason },
    { key: "st", header: "Status", cell: (r) => <DecisionCell table="hr_leaves" row={r} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Leaves"
        description="Leave requests and balances. Requests start Pending; approved leave counts against the yearly balance, and approved unpaid leave is deducted in payroll. Entitlements are set in Administration → Settings → HRM."
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> New leave request</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending requests" value={rows.filter((r) => r.status === "PENDING").length} tone={rows.some((r) => r.status === "PENDING") ? "warning" : "default"} />
        <Stat label="On leave today" value={onLeave.length} hint={onLeave.map((l) => ix.employee.get(l.employee_id)?.name).join(", ") || "Nobody"} />
        <Stat label="Approved this month" value={rows.filter((r) => r.status === "APPROVED" && r.from.startsWith(today.slice(0, 7))).reduce((s, r) => s + r.days, 0)} hint="days" />
        <Stat label="Rejected (year)" value={rows.filter((r) => r.status === "REJECTED" && r.from.startsWith(today.slice(0, 4))).length} />
      </div>
      <Section title="Leave balance" description={`Year ${today.slice(0, 4)} · approved and pending days count as used`} className="mb-4">
        <div className="mb-3 max-w-sm">
          <NativeSelect value={who} onChange={(e) => setWho(e.target.value)} aria-label="Employee" className="w-full">
            {staff.map((e) => <NativeSelectOption key={e.id} value={e.id}>{e.name} · {e.emp_no}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {bal.map((b) => (
            <div key={b.type} className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">{b.label}</div>
              <div className="mt-1 text-lg font-semibold tabular">{b.left == null ? "—" : b.left}<span className="text-xs font-normal text-muted-foreground">{b.days == null ? " no limit" : ` / ${b.days} left`}</span></div>
              <div className="text-[11px] text-muted-foreground">{b.used} used</div>
            </div>
          ))}
        </div>
      </Section>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.reason} ${r.type}`}
        filters={[
          { key: "s", label: "Status", options: opts(rows.map((r) => r.status)), get: (r) => r.status },
          { key: "t", label: "Type", options: LEAVE_TYPES.map((t) => ({ value: t.type, label: t.label })), get: (r) => r.type },
        ]}
        exportName="leaves"
      />
      <FormDialog open={adding} onOpenChange={setAdding} title="New leave request" description="Starts as Pending until approved.">
        {(close) => <LeaveForm close={close} />}
      </FormDialog>
    </>
  )
}

const schema = z
  .object({ employee_id: pick("Employee"), type: z.enum(["CASUAL", "SICK", "EARNED", "MATERNITY", "UNPAID"]), from: isoDate("Start date"), to: isoDate("End date"), reason: text("Reason", 5, 300) })
  .refine((v) => !v.from || !v.to || v.to >= v.from, { path: ["to"], message: "Can’t be before the start date" })

function LeaveForm({ close }: { close: () => void }) {
  const db = useDB()
  const run = useRun()
  const form = useZodForm(schema, { employee_id: "", type: "CASUAL", from: "", to: "", reason: "" })
  const [emp, type, from, to] = form.watch(["employee_id", "type", "from", "to"])
  const days = from && to && to >= from ? Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 : 0
  const left = emp && from ? leaveBalance(db, emp, from.slice(0, 4)).find((b) => b.type === type)?.left : undefined
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => requestLeave(v, p), "Leave requested")) close() }}>
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZSelect name="type" label="Leave type" options={LEAVE_TYPES.map((t) => ({ value: t.type, label: t.label }))} />
      <div className="flex items-end pb-2 text-xs text-muted-foreground">{left === undefined ? "" : left === null ? "No limit" : `${left} day(s) left this year`}</div>
      <ZInput name="from" label="From" type="date" />
      <ZInput name="to" label="To" type="date" hint={days ? `${days} day(s)` : undefined} />
      <ZTextarea name="reason" label="Reason" className="sm:col-span-2" placeholder="e.g. Family wedding in Sylhet" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Submit request</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
