"use client"

import { useState } from "react"
import { PlusIcon, ReceiptIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { submitExpense, settingsOf } from "@/lib/hrm"
import type { ExpenseCategory, HrExpense } from "@/lib/hrm-types"
import { fmtDate, labelize } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Money, PageHeader, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DecisionCell, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZSwitch, ZTextarea } from "@/components/erp/rhf"
import { pastDate, pick, positive, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function ExpensesView() {
  return (
    <HrmPage>
      <Expenses />
    </HrmPage>
  )
}

const CATEGORIES: ExpenseCategory[] = ["TRAVEL", "MEALS", "MOBILE", "OFFICE_SUPPLIES", "TRAINING", "MEDICAL", "OTHER"]

function Expenses() {
  const db = useDB()
  const ix = useIndex()
  const [adding, setAdding] = useState(false)
  const month = nowISO().slice(0, 7)
  const rows = [...db.hr_expenses].sort((a, b) => b.requested_at.localeCompare(a.requested_at))
  const sum = (xs: HrExpense[]) => xs.reduce((s, x) => s + x.amount_bdt, 0)

  const columns: Column<HrExpense>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "date", header: "Date", cell: (r) => fmtDate(r.date), value: (r) => r.date },
    { key: "cat", header: "Category", cell: (r) => labelize(r.category), value: (r) => r.category },
    { key: "desc", header: "Description", cell: (r) => <span className="block max-w-60 truncate text-xs" title={r.description}>{r.description}</span>, value: (r) => r.description },
    { key: "rc", header: "Receipt", cell: (r) => (r.receipt ? <ReceiptIcon className="size-4 text-emerald-600" aria-label="Receipt attached" /> : <span className="text-xs text-muted-foreground">None</span>), value: (r) => (r.receipt ? "Yes" : "No") },
    { key: "amt", header: "Amount", align: "right", cell: (r) => <Money value={r.amount_bdt} decimals={0} />, value: (r) => r.amount_bdt },
    { key: "st", header: "Status", cell: (r) => (r.status === "PAID" ? <span className="text-xs"><DecisionCell table="hr_expenses" row={r} /><span className="block text-muted-foreground">Reimbursed in payroll {r.paid_in}</span></span> : <DecisionCell table="hr_expenses" row={r} />), value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Expense claims"
        description={`Out-of-pocket business expenses claimed by employees. Approved claims are reimbursed in the next payroll run. Claims above ৳${settingsOf(db).expense_receipt_over.toLocaleString("en-IN")} need a receipt.`}
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> New expense claim</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Pending approval" value={<Money value={sum(rows.filter((r) => r.status === "PENDING"))} short />} hint={`${rows.filter((r) => r.status === "PENDING").length} claim(s)`} tone={rows.some((r) => r.status === "PENDING") ? "warning" : "default"} />
        <Stat label="Approved, to reimburse" value={<Money value={sum(rows.filter((r) => r.status === "APPROVED"))} short />} hint="paid in the next payroll" />
        <Stat label="Claimed this month" value={<Money value={sum(rows.filter((r) => r.date.startsWith(month)))} short />} />
        <Stat label="Reimbursed (year)" value={<Money value={sum(rows.filter((r) => r.status === "PAID" && r.date.startsWith(month.slice(0, 4))))} short />} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.description} ${r.category}`}
        filters={[
          { key: "s", label: "Status", options: opts(rows.map((r) => r.status)), get: (r) => r.status },
          { key: "c", label: "Category", options: CATEGORIES.map((c) => ({ value: c, label: labelize(c) })), get: (r) => r.category },
        ]}
        exportName="expense-claims"
      />
      <FormDialog open={adding} onOpenChange={setAdding} title="New expense claim" description="Starts as Pending until approved.">
        {(close) => <ExpenseForm close={close} />}
      </FormDialog>
    </>
  )
}

const schemaFor = (receiptOver: number, max: number) =>
  z
  .object({
    employee_id: pick("Employee"),
    date: pastDate("Date"),
    category: z.enum(["TRAVEL", "MEALS", "MOBILE", "OFFICE_SUPPLIES", "TRAINING", "MEDICAL", "OTHER"]),
    amount_bdt: positive("Amount").max(max, `At most ৳${max.toLocaleString("en-IN")} per claim`),
    description: text("Description", 5, 300),
    receipt: z.boolean(),
  })
  .refine((v) => !(v.amount_bdt > receiptOver) || v.receipt, { path: ["receipt"], message: `Claims above ৳${receiptOver.toLocaleString("en-IN")} need a receipt` })

function ExpenseForm({ close }: { close: () => void }) {
  const run = useRun()
  const cfg = settingsOf(useDB())
  const form = useZodForm(schemaFor(cfg.expense_receipt_over, cfg.expense_max), { employee_id: "", date: "", category: "TRAVEL", amount_bdt: Number.NaN, description: "", receipt: false })
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => submitExpense(v, p), "Expense claim submitted")) close() }}>
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZInput name="date" label="Date spent" type="date" />
      <ZSelect name="category" label="Category" options={CATEGORIES.map((c) => ({ value: c, label: labelize(c) }))} />
      <ZInput name="amount_bdt" label="Amount (৳)" type="number" min={0} placeholder="e.g. 1850" />
      <div className="flex items-end pb-2"><ZSwitch name="receipt" label="Receipt attached" /></div>
      <ZTextarea name="description" label="Description" className="sm:col-span-2" placeholder="e.g. Uber to Chattogram port and back" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Submit claim</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
