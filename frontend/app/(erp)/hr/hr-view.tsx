"use client"

import { useMemo, useState } from "react"
import { BanknoteIcon, CheckIcon, DownloadIcon, UsersIcon, SteeringWheelIcon } from "lucide-react"
import Link from "next/link"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { approvePayroll } from "@/lib/workflow"
import { disbursePayroll } from "@/lib/mgmt"
import { fmtDate, labelize } from "@/lib/format"
import type { PayrollRun } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat, Money, Masked, Callout } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function HrView() {
  return (
    <Guard cap={["hr.view", "finance.vendor_bill.approve"]} module="M8">
      <Hr />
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
  const [period, setPeriod] = useState<string | null>(null)
  const emps = db.employees
  const runs = useMemo(() => [...db.payroll_runs].sort((a, b) => b.period.localeCompare(a.period)), [db.payroll_runs])
  const current = runs.find((r) => r.period === period) ?? runs[0]
  const active = emps.filter((e) => e.status === "ACTIVE")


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
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" nativeButton={false} render={<Link href="/hr/employees" />}><UsersIcon /> Employees</Button>
            <Button variant="outline" nativeButton={false} render={<Link href="/hr/drivers" />}><SteeringWheelIcon /> Drivers</Button>
          </div>
        }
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
    </>
  )
}
