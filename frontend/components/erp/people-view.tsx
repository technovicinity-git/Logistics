"use client"

/* Employees page (staff + warehouse labour) and Drivers page, each with its own register and "Add" form. */
import { Suspense, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { PencilIcon, PlusIcon, UserXIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { driverBlocks } from "@/lib/transport"
import { fmtDate, labelize } from "@/lib/format"
import type { Employee } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Masked } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { EmployeeDialog, TerminateDialog } from "@/components/erp/register-dialogs"
import { Button } from "@/components/ui/button"

type Kind = "drivers" | "employees"

export function PeopleView({ kind }: { kind: Kind }) {
  return (
    <Guard cap="hr.view" module="M8">
      <Suspense>
        <People kind={kind} />
      </Suspense>
    </Guard>
  )
}

const DAY = 86_400_000

function People({ kind }: { kind: Kind }) {
  const db = useDB()
  const ix = useIndex()
  const { can } = useSession()
  const seesSalary = can("hr.salary.view")
  const [adding, setAdding] = useState(useSearchParams().get("new") === "1")
  const [term, setTerm] = useState<Employee | null>(null)
  const [editing, setEditing] = useState<Employee | null>(null)
  const drivers = kind === "drivers"
  const today = nowISO().slice(0, 10)
  const rows = db.employees.filter((e) => (drivers ? e.type === "DRIVER" : e.type !== "DRIVER"))
  const active = rows.filter((e) => e.status === "ACTIVE")
  const daysLeft = (d: string | null) => (d ? Math.round((Date.parse(d) - Date.parse(today)) / DAY) : null)
  const tripsOf = (id: string) => db.trips.filter((t) => t.driver_id === id)
  const onTrip = (id: string) => tripsOf(id).find((t) => t.status === "DISPATCHED" || t.status === "IN_TRANSIT")

  const sal = (v: number) => (seesSalary ? <Money value={v} decimals={0} /> : <Masked />)
  const terminate: Column<Employee> = {
    key: "act",
    header: "",
    noExport: true,
    cell: (r) =>
      r.status === "ACTIVE" && can("hr.manage") ? (
        <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="ghost" onClick={() => setEditing(r)}><PencilIcon /> Edit</Button>
          <Button size="xs" variant="ghost" onClick={() => setTerm(r)}><UserXIcon /> Terminate</Button>
        </span>
      ) : null,
  }
  const who: Column<Employee> = { key: "no", header: drivers ? "Driver" : "Employee", cell: (r) => <><span className="font-medium">{r.name}</span><Mono className="block text-[11px] text-muted-foreground">{r.emp_no}</Mono></>, value: (r) => r.name }
  const branch: Column<Employee> = { key: "br", header: "Branch", cell: (r) => ix.branch.get(r.branch_id)?.name ?? "—", value: (r) => ix.branch.get(r.branch_id)?.name }
  const status: Column<Employee> = { key: "st", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status }

  const columns: Column<Employee>[] = drivers
    ? [
        who,
        { key: "des", header: "Vehicle class", cell: (r) => r.designation.replace(/^Driver\s*\W*\s*/i, "") || "—", value: (r) => r.designation },
        branch,
        {
          key: "lic",
          header: "Driving licence",
          cell: (r) => {
            const d = daysLeft(r.licence_expiry)
            return (
              <span className="text-xs">
                <Mono>{r.licence_no ?? "—"}</Mono>
                <span className={`block ${d == null ? "" : d < 0 ? "font-medium text-red-700 dark:text-red-400" : d <= 30 ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>
                  {r.licence_expiry ? `${d! < 0 ? "Expired" : "Valid to"} ${fmtDate(r.licence_expiry)}${d! >= 0 && d! <= 30 ? ` · ${d} d left` : ""}` : "No expiry on file"}
                </span>
              </span>
            )
          },
          value: (r) => r.licence_expiry,
        },
        {
          key: "dispatch",
          header: "Can dispatch today",
          cell: (r) => {
            if (r.status !== "ACTIVE") return <span className="text-xs text-muted-foreground">—</span>
            const b = driverBlocks(r, today)
            const t = onTrip(r.id)
            if (b.length) return <StatusBadge value="BLOCKED" tone="red" label={b[0]} />
            if (t) return <StatusBadge value="ON_TRIP" tone="blue" label={`On ${t.trip_no}`} />
            return <StatusBadge value="AVAILABLE" tone="green" label="Available" />
          },
          value: (r) => (driverBlocks(r, today).length ? "BLOCKED" : onTrip(r.id) ? "ON_TRIP" : "AVAILABLE"),
        },
        { key: "trips", header: "Trips", align: "right", cell: (r) => tripsOf(r.id).length, value: (r) => tripsOf(r.id).length },
        { key: "sal", header: "Gross salary", align: "right", cell: (r) => sal(r.gross_salary_bdt), value: (r) => (seesSalary ? r.gross_salary_bdt : null), noExport: !seesSalary },
        status,
        terminate,
      ]
    : [
        who,
        { key: "des", header: "Designation", cell: (r) => <><span className="block max-w-56 truncate">{r.designation}</span><span className="text-[11px] text-muted-foreground">{r.department}</span></>, value: (r) => r.designation },
        { key: "type", header: "Type", cell: (r) => labelize(r.type), value: (r) => r.type },
        branch,
        { key: "join", header: "Joined", cell: (r) => fmtDate(r.join_date), value: (r) => r.join_date },
        { key: "att", header: "Attendance (Nov)", cell: (r) => <span className="text-xs tabular">{r.attendance.present} P · {r.attendance.leave} L · <span className={r.attendance.absent ? "text-red-700" : ""}>{r.attendance.absent} A</span></span>, value: (r) => r.attendance.present },
        { key: "sal", header: "Gross salary", align: "right", cell: (r) => sal(r.gross_salary_bdt), value: (r) => (seesSalary ? r.gross_salary_bdt : null), noExport: !seesSalary },
        status,
        terminate,
      ]

  const expiring = active.filter((e) => { const d = daysLeft(e.licence_expiry); return d != null && d <= 30 })
  const available = active.filter((e) => !driverBlocks(e, today).length && !onTrip(e.id))

  return (
    <>
      <PageHeader
        eyebrow={<Link href="/hr" className="hover:underline">HR & payroll</Link>}
        title={drivers ? "Drivers" : "Employees"}
        description={
          drivers
            ? "Drivers who can be assigned at dispatch. An expired licence or missing rest hours blocks a driver on the dispatch board (FR-TRN-002)."
            : "Office staff and warehouse labour: designation, branch, attendance and pay. Drivers have their own page."
        }
        actions={
          <Can cap="hr.manage">
            <Button onClick={() => setAdding(true)}><PlusIcon /> {drivers ? "Add driver" : "Add employee"}</Button>
          </Can>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={drivers ? "Active drivers" : "Active employees"} value={active.length} hint={`${rows.length - active.length} terminated`} />
        {drivers ? (
          <>
            <Stat label="Available today" value={available.length} tone={available.length ? "default" : "warning"} />
            <Stat label="On a trip" value={active.filter((e) => onTrip(e.id)).length} />
            <Stat label="Licence expiring ≤ 30 d" value={expiring.length} tone={expiring.some((e) => (daysLeft(e.licence_expiry) ?? 1) < 0) ? "critical" : expiring.length ? "warning" : "default"} />
          </>
        ) : (
          <>
            <Stat label="Staff" value={active.filter((e) => e.type === "STAFF").length} />
            <Stat label="Warehouse labour" value={active.filter((e) => e.type === "WAREHOUSE_LABOR").length} />
            <Stat label="Absences (Nov)" value={active.reduce((s, e) => s + e.attendance.absent, 0)} hint={`${active.reduce((s, e) => s + e.attendance.leave, 0)} leave days`} />
          </>
        )}
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.name} ${r.emp_no} ${r.designation} ${r.licence_no ?? ""}`}
        filters={[
          ...(drivers ? [] : [{ key: "t", label: "Type", options: opts(rows.map((e) => e.type), labelize), get: (r: Employee) => r.type }]),
          { key: "s", label: "Status", options: opts(rows.map((e) => e.status), labelize), get: (r) => r.status },
          { key: "b", label: "Branch", options: opts(rows.map((e) => e.branch_id), (v) => ix.branch.get(v)?.name ?? v), get: (r) => r.branch_id },
        ]}
        exportName={kind}
      />
      <EmployeeDialog open={adding} onOpenChange={setAdding} types={drivers ? ["DRIVER"] : ["STAFF", "WAREHOUSE_LABOR"]} />
      <EmployeeDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} types={drivers ? ["DRIVER"] : ["STAFF", "WAREHOUSE_LABOR"]} employee={editing} />
      <TerminateDialog e={term} onClose={() => setTerm(null)} />
    </>
  )
}
