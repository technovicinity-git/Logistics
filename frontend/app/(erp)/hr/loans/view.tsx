"use client"

import { useState } from "react"
import { PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { requestLoan, settingsOf } from "@/lib/hrm"
import type { HrLoan } from "@/lib/hrm-types"
import { labelize } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Bar, Money, PageHeader, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DecisionCell, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { count, pick, positive, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function LoansView() {
  return (
    <HrmPage>
      <Loans />
    </HrmPage>
  )
}

function Loans() {
  const db = useDB()
  const ix = useIndex()
  const [adding, setAdding] = useState(false)
  const rows = [...db.hr_loans].sort((a, b) => b.requested_at.localeCompare(a.requested_at))
  const active = rows.filter((r) => r.status === "APPROVED")

  const columns: Column<HrLoan>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "kind", header: "Type", cell: (r) => labelize(r.kind), value: (r) => r.kind },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.amount_bdt} decimals={0} />, value: (r) => r.amount_bdt },
    { key: "plan", header: "Repayment", cell: (r) => <span className="text-xs">{r.instalments} × <Money value={r.monthly_bdt} decimals={0} /> from {r.start_month}</span>, value: (r) => r.monthly_bdt },
    {
      key: "paid",
      header: "Repaid",
      cell: (r) => (
        <div className="w-32 space-y-1">
          <Bar value={r.repaid_bdt} max={r.amount_bdt} tone={r.repaid_bdt >= r.amount_bdt ? "green" : "blue"} />
          <span className="text-[11px] text-muted-foreground"><Money value={r.repaid_bdt} decimals={0} /> of <Money value={r.amount_bdt} decimals={0} /></span>
        </div>
      ),
      value: (r) => r.repaid_bdt / r.amount_bdt,
    },
    { key: "reason", header: "Reason", cell: (r) => <span className="block max-w-52 truncate text-xs" title={r.reason}>{r.reason}</span>, value: (r) => r.reason },
    { key: "st", header: "Status", cell: (r) => <DecisionCell table="hr_loans" row={r} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Loans & salary advances"
        description={`Employee loans and salary advances. Once approved, the monthly instalment is deducted automatically in each payroll run from the start month until the amount is repaid. An instalment can’t exceed ${settingsOf(db).loan_max_pct} % of gross salary.`}
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> New loan / advance</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending approval" value={rows.filter((r) => r.status === "PENDING").length} tone={rows.some((r) => r.status === "PENDING") ? "warning" : "default"} />
        <Stat label="Active loans" value={active.length} />
        <Stat label="Outstanding" value={<Money value={active.reduce((s, r) => s + r.amount_bdt - r.repaid_bdt, 0)} short />} />
        <Stat label="Monthly recovery" value={<Money value={active.reduce((s, r) => s + Math.min(r.monthly_bdt, r.amount_bdt - r.repaid_bdt), 0)} short />} hint="deducted in payroll" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.reason}`}
        filters={[{ key: "s", label: "Status", options: opts(rows.map((r) => r.status)), get: (r) => r.status }]}
        exportName="loans"
      />
      <FormDialog open={adding} onOpenChange={setAdding} title="New loan / salary advance" description="Starts as Pending until approved.">
        {(close) => <LoanForm close={close} />}
      </FormDialog>
    </>
  )
}

const schemaFor = (maxN: number) =>
  z.object({
  employee_id: pick("Employee"),
  kind: z.enum(["ADVANCE", "LOAN"]),
  amount_bdt: positive("Amount").max(2_000_000, "At most ৳20,00,000"),
  instalments: count("Instalments", 1, maxN),
  start_month: z.string().regex(/^\d{4}-\d{2}$/, "Pick the first deduction month"),
  reason: text("Reason", 5, 300),
})

function LoanForm({ close }: { close: () => void }) {
  const run = useRun()
  const cfg = settingsOf(useDB())
  const form = useZodForm(schemaFor(cfg.loan_max_instalments), { employee_id: "", kind: "ADVANCE", amount_bdt: Number.NaN, instalments: Number.NaN, start_month: "", reason: "" })
  const [amt, n] = form.watch(["amount_bdt", "instalments"])
  const monthly = amt > 0 && n > 0 ? Math.ceil(amt / n) : 0
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => requestLoan(v, p), "Request submitted")) close() }}>
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZSelect name="kind" label="Type" options={[{ value: "ADVANCE", label: "Salary advance" }, { value: "LOAN", label: "Loan" }]} />
      <ZInput name="amount_bdt" label="Amount (৳)" type="number" min={0} placeholder="e.g. 20000" />
      <ZInput name="instalments" label="Instalments (months)" type="number" min={1} max={cfg.loan_max_instalments} placeholder="e.g. 6" hint={monthly ? `৳${monthly.toLocaleString("en-IN")} per month` : undefined} />
      <ZInput name="start_month" label="First deduction month" type="month" />
      <ZTextarea name="reason" label="Reason" className="sm:col-span-2" placeholder="e.g. Medical treatment of a parent" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Submit request</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
