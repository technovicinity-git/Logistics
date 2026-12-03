"use client"

import { Suspense, useMemo, useState } from "react"
import { BanknoteIcon, CheckIcon, DownloadIcon, FingerprintIcon, PlusIcon, UserXIcon } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useDB, nowISO } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { approvePayroll } from "@/lib/workflow"
import { disbursePayroll, terminateEmployee } from "@/lib/mgmt"
import { fmtDate, labelize } from "@/lib/format"
import type { Employee, PayrollRun } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Money, Masked, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { EmployeeDialog } from "@/components/erp/register-dialogs"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { reason, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function HrView() {
  return (
    <Guard cap={["hr.view", "finance.vendor_bill.approve"]} module="M8">
      <Suspense>
        <Hr />
      </Suspense>
    </Guard>
  )
}

/** BOPLA: individual salary fields need hr.salary.view. */
function Sal({ v, show }: { v: number; show: boolean }) {
  return show ? <Money value={v} decimals={0} /> : <Masked />
}

function Hr() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { can, actsAs, ownWork } = useSession()
  const seesSalary = can("hr.salary.view")
  const approver = actsAs("finance_controller", "management")
  const [term, setTerm] = useState<Employee | null>(null)
  const [adding, setAdding] = useState(useSearchParams().get("new") === "driver")
  const [period, setPeriod] = useState<string | null>(null)
  const emps = db.employees
  const runs = useMemo(() => [...db.payroll_runs].sort((a, b) => b.period.localeCompare(a.period)), [db.payroll_runs])
  const current = runs.find((r) => r.period === period) ?? runs[0]
  const active = emps.filter((e) => e.status === "ACTIVE")
  const today = nowISO().slice(0, 10)

  const columns: Column<Employee>[] = [
    { key: "no", header: "Employee", cell: (r) => <><span className="font-medium">{r.name}</span><Mono className="block text-[11px] text-muted-foreground">{r.emp_no}</Mono></>, value: (r) => r.name },
    { key: "des", header: "Designation", cell: (r) => <><span className="block max-w-48 truncate">{r.designation}</span><span className="text-[11px] text-muted-foreground">{r.department} · {ix.branch.get(r.branch_id)?.code}</span></>, value: (r) => r.designation },
    { key: "type", header: "Type", cell: (r) => labelize(r.type), value: (r) => r.type },
    { key: "att", header: "Attendance (Nov)", cell: (r) => <span className="text-xs tabular">{r.attendance.present} P · {r.attendance.leave} L · <span className={r.attendance.absent ? "text-red-700" : ""}>{r.attendance.absent} A</span></span>, value: (r) => r.attendance.present },
    { key: "lic", header: "Driving licence", cell: (r) => (r.type !== "DRIVER" ? <span className="text-muted-foreground">—</span> : <span className={`text-xs ${r.licence_expiry && r.licence_expiry < today ? "font-medium text-red-700" : ""}`}>{r.licence_no} · {fmtDate(r.licence_expiry)}</span>), value: (r) => r.licence_expiry },
    { key: "sal", header: "Gross salary", align: "right", cell: (r) => <Sal v={r.gross_salary_bdt} show={seesSalary} />, value: (r) => (seesSalary ? r.gross_salary_bdt : null), noExport: !seesSalary },
    { key: "bio", header: "Biometric", cell: (r) => (r.biometric_purge_at ? <span className="text-xs text-muted-foreground">Purged {fmtDate(r.biometric_purge_at)}</span> : r.biometric_enrolled ? <FingerprintIcon className="size-4 text-emerald-600" aria-label="Enrolled" /> : "—"), value: (r) => (r.biometric_purge_at ? "PURGED" : r.biometric_enrolled ? "ENROLLED" : "NONE") },
    { key: "st", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
    {
      key: "act",
      header: "",
      noExport: true,
      cell: (r) => (r.status === "ACTIVE" && can("hr.manage") ? <Button size="xs" variant="ghost" onClick={(e) => { e.stopPropagation(); setTerm(r) }}><UserXIcon /> Terminate</Button> : null),
    },
  ]

  const bankFile = (pr: PayrollRun) => {
    const lines = pr.lines.map((l) => { const e = ix.employee.get(l.employee_id); return [e?.emp_no, e?.name, e?.bank_account, l.net.toFixed(2)].map((v) => `"${v ?? ""}"`).join(",") })
    const url = URL.createObjectURL(new Blob([["Emp no,Name,Account,Net (BDT)", ...lines].join("\n")], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `payroll-${pr.period}-beftn.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <PageHeader
        eyebrow="M8 · Management"
        steps="Step 33"
        title="HR & payroll"
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> Add employee / driver</Button></Can>}
        description="Staff, driver and warehouse labour records with attendance and leave; monthly payroll that ingests approved trip allowances and incentives, withholds TDS and produces the bank disbursement file. Individual salaries are visible only with hr.salary.view, and terminating an employee purges their biometric template (FR-MIS-003, PDPA 2026)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active headcount" value={active.length} hint={`${active.filter((e) => e.type === "DRIVER").length} drivers · ${active.filter((e) => e.type === "WAREHOUSE_LABOR").length} warehouse`} />
        <Stat label="Absences (Nov)" value={active.reduce((s, e) => s + e.attendance.absent, 0)} hint={`${active.reduce((s, e) => s + e.attendance.leave, 0)} leave days`} />
        <Stat label={`Payroll ${runs[0]?.period ?? ""} net`} value={<Money value={runs[0]?.totals.net} short />} hint={<StatusBadge value={runs[0]?.status} />} />
        <Stat label="Biometric templates purged" value={emps.filter((e) => e.biometric_purge_at).length} hint="on termination (PDPA)" />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Section title="Payroll runs" description="Prepared by HR · approved and released by the Finance Controller">
          <ul className="divide-y text-sm">
            {runs.map((r) => (
              <li key={r.id} className="py-2">
                <button type="button" className={`flex w-full items-center gap-2 text-left ${current?.id === r.id ? "font-medium" : ""}`} onClick={() => setPeriod(r.period)}>
                  <Mono>{r.period}</Mono>
                  <StatusBadge value={r.status} />
                  <span className="ml-auto"><Money value={r.totals.net} short /></span>
                </button>
                <div className="mt-1 text-xs text-muted-foreground">Prepared by {ix.user.get(r.prepared_by)?.name}{r.approved_by ? ` · approved by ${ix.user.get(r.approved_by)?.name}` : ""}{r.disbursed_at ? ` · paid ${fmtDate(r.disbursed_at)}` : ""}</div>
                {current?.id === r.id && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {r.status === "PENDING_APPROVAL" && approver && <Button size="xs" disabled={ownWork(r.prepared_by)} onClick={() => run((p) => approvePayroll(r.id, p), "Payroll approved")}><CheckIcon /> Approve</Button>}
                    {r.status === "APPROVED" && approver && <Button size="xs" onClick={() => run((p) => disbursePayroll(r.id, p), "Salaries released to bank")}><BanknoteIcon /> Release to bank</Button>}
                    {r.status !== "PENDING_APPROVAL" && (approver || seesSalary) && <Button size="xs" variant="outline" onClick={() => bankFile(r)}><DownloadIcon /> Bank file</Button>}
                    {r.status === "PENDING_APPROVAL" && !approver && <span className="text-xs text-muted-foreground">Waiting for Finance Controller</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Section>
        {current && (
          <Section title={`Payroll ${current.period}`} description="Basic + trip allowance + incentive − TDS" className="xl:col-span-2" contentClassName="px-0">
            {!seesSalary && <div className="px-4 pb-2"><Callout tone="info" title="Salary lines masked">You see the run totals needed to approve; individual pay needs hr.salary.view (BOPLA).</Callout></div>}
            <div className="max-h-96 overflow-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Employee</TableHead>
                    <TableHead className="text-right">Basic</TableHead>
                    <TableHead className="text-right">Trip allowance</TableHead>
                    <TableHead className="text-right">Incentive</TableHead>
                    <TableHead className="text-right">TDS</TableHead>
                    <TableHead className="pr-4 text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {current.lines.map((l) => {
                    const e = ix.employee.get(l.employee_id)
                    return (
                      <TableRow key={l.employee_id}>
                        <TableCell className="pl-4">{e?.name}<span className="block text-[11px] text-muted-foreground">{labelize(e?.type)}</span></TableCell>
                        <TableCell className="text-right"><Sal v={l.basic_gross} show={seesSalary} /></TableCell>
                        <TableCell className="text-right">{l.trip_allowance ? <Sal v={l.trip_allowance} show={seesSalary} /> : "—"}</TableCell>
                        <TableCell className="text-right">{l.incentive ? <Sal v={l.incentive} show={seesSalary} /> : "—"}</TableCell>
                        <TableCell className="text-right"><Sal v={l.tds} show={seesSalary} /></TableCell>
                        <TableCell className="pr-4 text-right font-medium"><Sal v={l.net} show={seesSalary} /></TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell className="pl-4">Total · {current.lines.length} employees</TableCell>
                    <TableCell className="text-right" colSpan={3}>Gross <Money value={current.totals.gross} decimals={0} /></TableCell>
                    <TableCell className="text-right"><Money value={current.totals.tds} decimals={0} /></TableCell>
                    <TableCell className="pr-4 text-right"><Money value={current.totals.net} decimals={0} /></TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </Section>
        )}
      </div>
      <Can cap="hr.view">
        <h2 className="mt-6 mb-2 text-sm font-semibold">Employees</h2>
        <DataTable
          rows={emps}
          columns={columns}
          rowKey={(r) => r.id}
          search={(r) => `${r.name} ${r.emp_no} ${r.designation}`}
          filters={[
            { key: "t", label: "Type", options: opts(emps.map((e) => e.type), labelize), get: (r) => r.type },
            { key: "s", label: "Status", options: opts(emps.map((e) => e.status), labelize), get: (r) => r.status },
            { key: "b", label: "Branch", options: opts(emps.map((e) => e.branch_id), (v) => ix.branch.get(v)?.name ?? v), get: (r) => r.branch_id },
          ]}
          exportName="employees"
        />
      </Can>
      <TerminateDialog e={term} onClose={() => setTerm(null)} />
      <EmployeeDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}

const terminateSchema = z.object({ reason: reason(10) })

function TerminateDialog({ e, onClose }: { e: Employee | null; onClose: () => void }) {
  return (
    <Dialog open={!!e} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{e && <TerminateForm key={e.id} e={e} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function TerminateForm({ e, onClose }: { e: Employee; onClose: () => void }) {
  const run = useRun()
  const form = useZodForm(terminateSchema, { reason: "" })
  return (
    <>
      <DialogHeader>
        <DialogTitle>Terminate {e.name}</DialogTitle>
        <DialogDescription>Their login is disabled and, under PDPA 2026, the biometric template is deleted. The deletion is logged in the audit trail. This can’t be undone.</DialogDescription>
      </DialogHeader>
      <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => terminateEmployee(e.id, v.reason, p), "Employee terminated · biometric template purged")) onClose() }}>
        <ZInput name="reason" label="Reason" placeholder="e.g. Resignation accepted, last day 30 Nov" autoFocus />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit variant="destructive">Terminate &amp; purge</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
