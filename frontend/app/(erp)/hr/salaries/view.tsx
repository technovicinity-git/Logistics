"use client"

import Link from "next/link"
import { useState } from "react"
import { CalculatorIcon, PencilIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { generatePayroll, grossOf, overtimeRate, payslipFor, saveSalary, settingsOf } from "@/lib/hrm"
import type { Employee } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { Can, useSession } from "@/components/erp/session"
import { Masked, Money, PageHeader, Stat, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { EmpCell, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { isoDate, money, positive, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DialogFooter } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function SalariesView() {
  return (
    <HrmPage>
      <Salaries />
    </HrmPage>
  )
}

function Salaries() {
  const db = useDB()
  const { can } = useSession()
  const see = can("hr.salary.view")
  const [editing, setEditing] = useState<Employee | null>(null)
  const [gen, setGen] = useState(false)
  const staff = db.employees.filter((e) => e.status === "ACTIVE").sort((a, b) => a.name.localeCompare(b.name))
  const sal = (id: string) => db.hr_salaries.find((s) => s.employee_id === id)
  const m = (v: number | undefined) => (see ? <Money value={v ?? 0} decimals={0} /> : <Masked />)
  const total = staff.reduce((t, e) => t + grossOf(sal(e.id)), 0)

  const columns: Column<Employee>[] = [
    { key: "emp", header: "Employee", cell: (e) => <EmpCell id={e.id} />, value: (e) => e.name },
    { key: "b", header: "Basic", align: "right", cell: (e) => m(sal(e.id)?.basic), value: (e) => (see ? sal(e.id)?.basic : null), noExport: !see },
    { key: "hr", header: "House rent", align: "right", cell: (e) => m(sal(e.id)?.house_rent), value: (e) => (see ? sal(e.id)?.house_rent : null), noExport: !see },
    { key: "md", header: "Medical", align: "right", cell: (e) => m(sal(e.id)?.medical), value: (e) => (see ? sal(e.id)?.medical : null), noExport: !see },
    { key: "cv", header: "Conveyance", align: "right", cell: (e) => m(sal(e.id)?.conveyance), value: (e) => (see ? sal(e.id)?.conveyance : null), noExport: !see },
    { key: "ot", header: "Other", align: "right", cell: (e) => m(sal(e.id)?.other), value: (e) => (see ? sal(e.id)?.other : null), noExport: !see },
    { key: "g", header: "Gross / month", align: "right", cell: (e) => <span className="font-medium">{m(grossOf(sal(e.id)))}</span>, value: (e) => (see ? grossOf(sal(e.id)) : null), noExport: !see },
    { key: "r", header: "OT rate / h", align: "right", cell: (e) => (see ? <Money value={overtimeRate(db, e.id)} /> : <Masked />), value: (e) => (see ? overtimeRate(db, e.id) : null), noExport: !see },
    { key: "a", header: "", noExport: true, cell: (e) => <Can cap="hr.manage"><Button size="xs" variant="ghost" onClick={(ev) => { ev.stopPropagation(); setEditing(e) }}><PencilIcon /> Edit</Button></Can> },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Salaries"
        description="Monthly salary structure per employee (basic, house rent, medical, conveyance, other). Payroll is generated from it each month, adding approved overtime and expense reimbursements and deducting absences, unpaid leave, loan instalments and TDS."
        actions={<Can cap="hr.manage"><Button onClick={() => setGen(true)}><CalculatorIcon /> Generate payroll</Button></Can>}
      />
      {!see && <div className="mb-4"><Callout tone="info" title="Amounts masked">Individual salaries need hr.salary.view.</Callout></div>}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="On payroll" value={staff.filter((e) => sal(e.id)).length} hint={`${staff.filter((e) => !sal(e.id)).length} without a structure`} />
        <Stat label="Monthly gross" value={see ? <Money value={total} short /> : <Masked />} />
        <Stat label="Average gross" value={see ? <Money value={staff.length ? total / staff.length : 0} short /> : <Masked />} />
        <Stat label="Payroll runs" value={db.payroll_runs.length} hint={<Link href="/hr" className="text-primary hover:underline">Open payroll →</Link>} />
      </div>
      <DataTable
        rows={staff}
        columns={columns}
        rowKey={(e) => e.id}
        search={(e) => `${e.name} ${e.emp_no} ${e.designation}`}
        filters={[{ key: "d", label: "Department", options: opts(staff.map((e) => e.department)), get: (e) => e.department }, { key: "t", label: "Type", options: opts(staff.map((e) => e.type)), get: (e) => e.type }]}
        exportName="salaries"
      />
      <FormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing ? `Salary · ${editing.name}` : ""} description={`Basic must be at least ${settingsOf(db).basic_min_pct} % of gross; it drives overtime and gratuity.`}>
        {(close) => editing && <SalaryForm e={editing} close={close} />}
      </FormDialog>
      <FormDialog open={gen} onOpenChange={setGen} title="Generate payroll" description="Creates the month’s payroll run for approval on the Payroll page." wide>
        {(close) => <GenerateForm close={close} />}
      </FormDialog>
    </>
  )
}

const salSchemaFor = (pct: number) =>
  z
  .object({ basic: positive("Basic"), house_rent: money("House rent"), medical: money("Medical"), conveyance: money("Conveyance"), other: money("Other"), effective_from: isoDate("Effective from") })
  .refine((v) => v.basic >= (v.basic + v.house_rent + v.medical + v.conveyance + v.other) * (pct / 100), { path: ["basic"], message: `Basic should be at least ${pct} % of gross` })

function SalaryForm({ e, close }: { e: Employee; close: () => void }) {
  const db = useDB()
  const run = useRun()
  const s = db.hr_salaries.find((x) => x.employee_id === e.id)
  const form = useZodForm(salSchemaFor(settingsOf(db).basic_min_pct), s ? { basic: s.basic, house_rent: s.house_rent, medical: s.medical, conveyance: s.conveyance, other: s.other, effective_from: s.effective_from } : { basic: Number.NaN, house_rent: Number.NaN, medical: Number.NaN, conveyance: Number.NaN, other: Number.NaN, effective_from: "" })
  const v = form.watch()
  const gross = [v.basic, v.house_rent, v.medical, v.conveyance, v.other].reduce((t: number, x) => t + (Number(x) || 0), 0)
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (x) => { if (await run((p) => saveSalary({ ...x, employee_id: e.id }, p), "Salary saved")) close() }}>
      <ZInput name="basic" label="Basic (৳)" type="number" min={0} placeholder="e.g. 36000" />
      <ZInput name="house_rent" label="House rent (৳)" type="number" min={0} placeholder="e.g. 18000" />
      <ZInput name="medical" label="Medical (৳)" type="number" min={0} placeholder="e.g. 3600" />
      <ZInput name="conveyance" label="Conveyance (৳)" type="number" min={0} placeholder="e.g. 2400" />
      <ZInput name="other" label="Other allowance (৳)" type="number" min={0} placeholder="0" />
      <ZInput name="effective_from" label="Effective from" type="date" />
      <p className="text-sm sm:col-span-2">Gross per month: <b className="tabular">৳{gross.toLocaleString("en-IN")}</b></p>
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Save salary</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

function GenerateForm({ close }: { close: () => void }) {
  const db = useDB()
  const run = useRun()
  const now = nowISO().slice(0, 7)
  const [period, setPeriod] = useState(now)
  const exists = db.payroll_runs.some((r) => r.period === period)
  const staff = db.employees.filter((e) => e.status === "ACTIVE")
  const slips = staff.map((e) => ({ e, s: payslipFor(db, e.id, period) })).filter((x) => x.s.salary > 0)
  const sum = (k: "salary" | "overtime" | "unpaid" | "loan" | "reimbursement" | "tds" | "net") => slips.reduce((t, x) => t + x.s[k], 0)
  return (
    <div className="grid gap-3">
      <label className="grid max-w-48 gap-1.5 text-xs font-medium">
        Payroll month
        <Input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
      </label>
      {exists ? (
        <Callout tone="warning" title={`Payroll for ${period} already exists`}>Open the Payroll page to approve or release it.</Callout>
      ) : (
        <div className="max-h-80 overflow-auto rounded-lg border">
          <Table data-sort="off">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-3">Employee</TableHead>
                <TableHead className="text-right">Salary</TableHead>
                <TableHead className="text-right">Overtime</TableHead>
                <TableHead className="text-right">Absent / unpaid</TableHead>
                <TableHead className="text-right">Loan</TableHead>
                <TableHead className="text-right">Reimburse</TableHead>
                <TableHead className="text-right">TDS</TableHead>
                <TableHead className="pr-3 text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {slips.map(({ e, s }) => (
                <TableRow key={e.id}>
                  <TableCell className="pl-3 text-xs">{e.name}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.salary.toLocaleString("en-IN")}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.overtime ? `+${s.overtime.toLocaleString("en-IN")} (${s.otHours} h)` : "—"}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.unpaid ? `−${s.unpaid.toLocaleString("en-IN")} (${s.unpaidDays} d)` : "—"}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.loan ? `−${s.loan.toLocaleString("en-IN")}` : "—"}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.reimbursement ? `+${s.reimbursement.toLocaleString("en-IN")}` : "—"}</TableCell>
                  <TableCell className="text-right text-xs tabular">{s.tds ? `−${s.tds.toLocaleString("en-IN")}` : "—"}</TableCell>
                  <TableCell className="pr-3 text-right text-xs font-medium tabular">{s.net.toLocaleString("en-IN")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className="pl-3 text-xs">{slips.length} employees</TableCell>
                {(["salary", "overtime", "unpaid", "loan", "reimbursement", "tds"] as const).map((k) => <TableCell key={k} className="text-right text-xs tabular">{sum(k).toLocaleString("en-IN")}</TableCell>)}
                <TableCell className="pr-3 text-right text-xs font-semibold tabular">{sum("net").toLocaleString("en-IN")}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <Button disabled={exists || !slips.length} onClick={async () => { if (await run((p) => generatePayroll(period, p), `Payroll ${period} created — approve it on the Payroll page`)) close() }}>
          <CalculatorIcon /> Generate {period}
        </Button>
      </DialogFooter>
    </div>
  )
}
