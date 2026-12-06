"use client"

import { useState } from "react"
import { PlusIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { overtimeRate, requestOvertime, settingsOf } from "@/lib/hrm"
import type { HrOvertime } from "@/lib/hrm-types"
import { fmtDate } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can, useSession } from "@/components/erp/session"
import { Masked, Money, PageHeader, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DecisionCell, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { num, pastDate, pick, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function OvertimeView() {
  return (
    <HrmPage>
      <Overtime />
    </HrmPage>
  )
}

function Overtime() {
  const db = useDB()
  const ix = useIndex()
  const { can } = useSession()
  const pay = can("hr.salary.view")
  const [adding, setAdding] = useState(false)
  const cfg = settingsOf(db)
  const month = nowISO().slice(0, 7)
  const rows = [...db.hr_overtime].sort((a, b) => b.date.localeCompare(a.date))
  const amount = (r: HrOvertime) => Math.round(r.hours * overtimeRate(db, r.employee_id))
  const approvedMonth = rows.filter((r) => r.status === "APPROVED" && r.date.startsWith(month))

  const columns: Column<HrOvertime>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "h", header: "Hours", align: "right", cell: (r) => r.hours, value: (r) => r.hours },
    { key: "rate", header: "Rate / h", align: "right", cell: (r) => (pay ? <Money value={overtimeRate(db, r.employee_id)} /> : <Masked />), value: (r) => (pay ? overtimeRate(db, r.employee_id) : null), noExport: !pay },
    { key: "amt", header: "Amount", align: "right", cell: (r) => (pay ? <Money value={amount(r)} decimals={0} /> : <Masked />), value: (r) => (pay ? amount(r) : null), noExport: !pay },
    { key: "reason", header: "Reason", cell: (r) => <span className="block max-w-56 truncate text-xs" title={r.reason}>{r.reason}</span>, value: (r) => r.reason },
    { key: "st", header: "Status", cell: (r) => <DecisionCell table="hr_overtime" row={r} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Overtime"
        description={`Hours worked beyond the normal day. Paid at ${cfg.ot_multiplier}× the basic hourly rate (basic ÷ ${cfg.ot_divisor_hours} h, Bangladesh Labour Act s.108); approved hours are added to that month’s payroll. Capped at ${cfg.ot_daily_cap} hours a day.`}
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> Record overtime</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending approval" value={rows.filter((r) => r.status === "PENDING").length} tone={rows.some((r) => r.status === "PENDING") ? "warning" : "default"} />
        <Stat label="Approved hours (month)" value={approvedMonth.reduce((s, r) => s + r.hours, 0)} />
        <Stat label="Overtime cost (month)" value={pay ? <Money value={approvedMonth.reduce((s, r) => s + amount(r), 0)} short /> : <Masked />} />
        <Stat label="People with overtime (month)" value={new Set(approvedMonth.map((r) => r.employee_id)).size} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.reason}`}
        filters={[{ key: "s", label: "Status", options: opts(rows.map((r) => r.status)), get: (r) => r.status }]}
        exportName="overtime"
      />
      <FormDialog open={adding} onOpenChange={setAdding} title="Record overtime" description="Starts as Pending until approved.">
        {(close) => <OvertimeForm close={close} />}
      </FormDialog>
    </>
  )
}

const schemaFor = (cap: number) =>
  z.object({
    employee_id: pick("Employee"),
    date: pastDate("Date"),
    hours: num("Hours").gt(0, "Hours must be more than 0").max(cap, `At most ${cap} hours a day`),
    reason: text("Reason", 5, 300),
  })

function OvertimeForm({ close }: { close: () => void }) {
  const run = useRun()
  const cap = settingsOf(useDB()).ot_daily_cap
  const form = useZodForm(schemaFor(cap), { employee_id: "", date: "", hours: Number.NaN, reason: "" })
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => requestOvertime(v, p), "Overtime recorded")) close() }}>
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZInput name="date" label="Date" type="date" />
      <ZInput name="hours" label="Hours" type="number" min={0.5} max={cap} step={0.5} placeholder="e.g. 2.5" />
      <ZTextarea name="reason" label="Reason" className="sm:col-span-2" placeholder="e.g. Vessel berthed late — container unloading" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Submit</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
