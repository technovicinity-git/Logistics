"use client"

import { useState } from "react"
import { CalendarCheckIcon, PencilIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import Link from "next/link"
import { markAllPresent, setAttendance, settingsOf } from "@/lib/hrm"
import type { AttendanceStatus } from "@/lib/hrm-types"
import type { Employee } from "@/lib/types"
import { fmtDate, labelize } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Stat, Callout } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { EmpCell, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { optText, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DialogFooter } from "@/components/ui/dialog"

export function AttendanceView() {
  return (
    <HrmPage>
      <Attendance />
    </HrmPage>
  )
}

const STATUSES: AttendanceStatus[] = ["PRESENT", "LATE", "HALF_DAY", "ABSENT", "LEAVE", "HOLIDAY"]
const TONE = { PRESENT: "green", LATE: "amber", HALF_DAY: "amber", ABSENT: "red", LEAVE: "blue", HOLIDAY: "gray" } as const
type Row = { e: Employee; status: AttendanceStatus | null; check_in: string | null; check_out: string | null; note: string | null }

function Attendance() {
  const db = useDB()
  const run = useRun()
  const today = nowISO().slice(0, 10)
  const [date, setDate] = useState(today)
  const [editing, setEditing] = useState<Row | null>(null)
  const holidayToday = db.hr_holidays.find((h) => h.date === date)
  const cfg = settingsOf(db)
  const weekday = new Date(date + "T00:00:00Z").getUTCDay()
  const dayOff = cfg.weekly_off.includes(weekday)
  const onLeave = new Set(db.hr_leaves.filter((l) => l.status === "APPROVED" && l.from <= date && date <= l.to).map((l) => l.employee_id))
  const rows: Row[] = db.employees
    .filter((e) => e.status === "ACTIVE")
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => {
      const a = db.hr_attendance.find((x) => x.employee_id === e.id && x.date === date)
      return { e, status: a?.status ?? (onLeave.has(e.id) ? "LEAVE" : null), check_in: a?.check_in ?? null, check_out: a?.check_out ?? null, note: a?.note ?? null }
    })
  const countOf = (s: AttendanceStatus) => rows.filter((r) => r.status === s).length
  const hours = (r: Row) => {
    if (!r.check_in || !r.check_out) return null
    const [a, b] = [r.check_in, r.check_out].map((t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)))
    return Math.round(((b - a) / 60) * 10) / 10
  }

  const columns: Column<Row>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.e.id} />, value: (r) => r.e.name },
    { key: "st", header: "Status", cell: (r) => (r.status ? <StatusBadge value={r.status} tone={TONE[r.status]} /> : <span className="text-xs text-muted-foreground">Not marked</span>), value: (r) => r.status ?? "" },
    { key: "in", header: "Check-in", cell: (r) => r.check_in ?? "—", value: (r) => r.check_in },
    { key: "out", header: "Check-out", cell: (r) => r.check_out ?? "—", value: (r) => r.check_out },
    { key: "h", header: "Hours", align: "right", cell: (r) => hours(r) ?? "—", value: (r) => hours(r) },
    { key: "note", header: "Note", cell: (r) => <span className="text-xs text-muted-foreground">{r.note ?? ""}</span>, value: (r) => r.note },
    { key: "act", header: "", noExport: true, cell: (r) => <Can cap="hr.manage"><Button size="xs" variant="ghost" onClick={(ev) => { ev.stopPropagation(); setEditing(r) }}><PencilIcon /> Mark</Button></Can> },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Attendance & holidays"
        description={`Daily check-in / check-out per employee. Office hours ${cfg.office_start}–${cfg.office_end}; a check-in more than ${cfg.late_after_min} min late is marked Late. Approved leave shows automatically; absent days are deducted in payroll.`}
        actions={
          <div className="flex items-center gap-2">
            <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value || today)} aria-label="Attendance date" className="w-40" />
            <Can cap="hr.manage">
              <Button onClick={() => run((p) => markAllPresent(date, p), "Everyone else marked present")} disabled={date > today}>
                <CalendarCheckIcon /> Mark the rest present
              </Button>
            </Can>
          </div>
        }
      />
      {(holidayToday || dayOff) && (
        <div className="mb-4">
          <Callout tone="info" title={holidayToday ? `Holiday: ${holidayToday.name}` : `${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][weekday]} — weekly day off`}>Attendance isn’t expected on this day.</Callout>
        </div>
      )}
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Present" value={countOf("PRESENT")} />
        <Stat label="Late" value={countOf("LATE")} tone={countOf("LATE") ? "warning" : "default"} />
        <Stat label="Absent" value={countOf("ABSENT")} tone={countOf("ABSENT") ? "critical" : "default"} />
        <Stat label="On leave" value={countOf("LEAVE")} />
        <Stat label="Not marked" value={rows.filter((r) => !r.status).length} hint={fmtDate(date)} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.e.id}
        search={(r) => `${r.e.name} ${r.e.emp_no} ${r.e.department}`}
        filters={[
          { key: "s", label: "Status", options: opts(rows.map((r) => r.status ?? "NOT_MARKED"), labelize), get: (r) => r.status ?? "NOT_MARKED" },
          { key: "d", label: "Department", options: opts(rows.map((r) => r.e.department)), get: (r) => r.e.department },
        ]}
        exportName={`attendance-${date}`}
      />
      <p className="mt-3 text-xs text-muted-foreground">Office hours, the late threshold, weekly days off and the holiday calendar are set in <Link href="/admin/settings?tab=hrm" className="text-primary hover:underline">Administration → Settings → HRM</Link>.</p>

      <FormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing ? `Attendance · ${editing.e.name}` : ""} description={fmtDate(date)}>
        {(close) => editing && <AttendanceForm row={editing} date={date} close={close} />}
      </FormDialog>
    </>
  )
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const attSchema = z
  .object({ status: z.enum(["PRESENT", "LATE", "HALF_DAY", "ABSENT", "LEAVE", "HOLIDAY"]), check_in: z.string(), check_out: z.string(), note: optText("Note", 200) })
  .superRefine((v, ctx) => {
    const timed = v.status === "PRESENT" || v.status === "LATE" || v.status === "HALF_DAY"
    if (timed && !TIME.test(v.check_in)) ctx.addIssue({ code: "custom", path: ["check_in"], message: "Give the check-in time" })
    if (v.check_out && !TIME.test(v.check_out)) ctx.addIssue({ code: "custom", path: ["check_out"], message: "Use HH:MM" })
    if (timed && v.check_in && v.check_out && v.check_out <= v.check_in) ctx.addIssue({ code: "custom", path: ["check_out"], message: "Must be after check-in" })
  })

function AttendanceForm({ row, date, close }: { row: Row; date: string; close: () => void }) {
  const run = useRun()
  const form = useZodForm(attSchema, { status: row.status ?? "PRESENT", check_in: row.check_in ?? "", check_out: row.check_out ?? "", note: row.note ?? "" })
  const status = form.watch("status")
  const timed = status === "PRESENT" || status === "LATE" || status === "HALF_DAY"
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => setAttendance({ ...v, employee_id: row.e.id, date }, p), "Attendance saved")) close() }}>
      <ZSelect name="status" label="Status" className="sm:col-span-2" options={STATUSES.map((s) => ({ value: s, label: labelize(s) }))} />
      {timed && (
        <>
          <ZInput name="check_in" label="Check-in" type="time" />
          <ZInput name="check_out" label="Check-out" type="time" />
        </>
      )}
      <ZInput name="note" label="Note" className="sm:col-span-2" placeholder="e.g. Traffic on Dhaka–Ctg highway" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Save</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
