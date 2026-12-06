"use client"

/* Administration → Settings → HRM: rules the HRM pages use. */
import { useState } from "react"
import { PencilIcon, PlusIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { deleteHoliday, saveHoliday, saveHrSettings, settingsOf } from "@/lib/hrm"
import type { HrHoliday, HrSettings } from "@/lib/hrm-types"
import { DEFAULT_HR_SETTINGS } from "@/lib/hrm-types"
import { fmtDate } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Section, StatusBadge } from "@/components/erp/ui"
import { DataTable, type Column } from "@/components/erp/data-table"
import { DeleteButton, FormDialog } from "@/components/erp/hrm-kit"
import { useZodForm, ZCheckGroup, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { count, isoDate, num, positive, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { DepartmentsPanel } from "./departments-panel"

const TABS = [
  ["schedule", "Work schedule & holidays"],
  ["leave", "Leave policy"],
  ["payroll", "Overtime & payroll"],
  ["claims", "Expenses & loans"],
  ["departments", "Departments"],
] as const

export function HrmSettingsPanel() {
  const [tab, setTab] = useState("schedule")
  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
      <TabsList className="mb-4 flex-wrap">
        {TABS.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}
      </TabsList>
      <TabsContent value="schedule"><ScheduleTab /><HolidaysPanel /></TabsContent>
      <TabsContent value="leave"><LeaveTab /></TabsContent>
      <TabsContent value="payroll"><PayrollTab /></TabsContent>
      <TabsContent value="claims"><ClaimsTab /></TabsContent>
      <TabsContent value="departments"><DepartmentsPanel /></TabsContent>
    </Tabs>
  )
}

/** Save + restore-defaults buttons shared by the settings forms. */
export function SaveBar({ onReset }: { onReset?: () => void }) {
  return (
    <Can cap={["hr.manage", "rbac.user.create"]}>
      <div className="flex gap-2 sm:col-span-full">
        <ZSubmit>Save settings</ZSubmit>
        {onReset && <Button type="button" variant="ghost" onClick={onReset}>Restore defaults</Button>}
      </div>
    </Can>
  )
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

const scheduleSchema = z
  .object({
    weekly_off: z.array(z.string()).max(3, "At most 3 days off"),
    office_start: z.string().regex(TIME, "Pick the start time"),
    office_end: z.string().regex(TIME, "Pick the end time"),
    late_after_min: count("Grace period", 0, 120),
  })
  .refine((v) => v.office_end > v.office_start, { path: ["office_end"], message: "Must be after the start time" })

function ScheduleTab() {
  const db = useDB()
  const run = useRun()
  const toForm = (x: HrSettings) => ({ weekly_off: x.weekly_off.map(String), office_start: x.office_start, office_end: x.office_end, late_after_min: x.late_after_min })
  const form = useZodForm(scheduleSchema, toForm(settingsOf(db)))
  return (
    <Section title="Working week & office hours" description="Used by attendance (late marking, “mark the rest present”) and leave." className="mb-4">
      <ZForm form={form} className="grid gap-4 sm:grid-cols-3" onSubmit={(v) => run((p) => saveHrSettings({ ...v, weekly_off: v.weekly_off.map(Number).sort() }, p), "Work schedule saved")}>
        <ZCheckGroup name="weekly_off" label="Weekly days off" className="sm:row-span-2" options={DAYS.map((d, i) => ({ value: String(i), label: d }))} />
        <ZInput name="office_start" label="Office starts" type="time" />
        <ZInput name="office_end" label="Office ends" type="time" />
        <ZInput name="late_after_min" label="Late after (minutes)" type="number" min={0} hint="Grace period after the start time" placeholder="e.g. 15" />
        <SaveBar onReset={() => form.reset(toForm(DEFAULT_HR_SETTINGS))} />
      </ZForm>
    </Section>
  )
}

const leaveSchema = z.object({ CASUAL: count("Casual leave", 0, 60), SICK: count("Sick leave", 0, 60), EARNED: count("Earned leave", 0, 60), MATERNITY: count("Maternity leave", 0, 365) })

function LeaveTab() {
  const db = useDB()
  const run = useRun()
  const form = useZodForm(leaveSchema, settingsOf(db).leave_days)
  return (
    <Section title="Leave entitlements" description="Days per calendar year. Defaults follow the Bangladesh Labour Act 2006; unpaid leave has no limit and is deducted in payroll.">
      <ZForm form={form} className="grid gap-4 sm:grid-cols-4" onSubmit={(v) => run((p) => saveHrSettings({ leave_days: v }, p), "Leave policy saved")}>
        <ZInput name="CASUAL" label="Casual leave (days)" type="number" min={0} placeholder="10" />
        <ZInput name="SICK" label="Sick leave (days)" type="number" min={0} placeholder="14" />
        <ZInput name="EARNED" label="Earned / annual (days)" type="number" min={0} placeholder="18" />
        <ZInput name="MATERNITY" label="Maternity (days)" type="number" min={0} placeholder="112" />
        <SaveBar onReset={() => form.reset(DEFAULT_HR_SETTINGS.leave_days)} />
      </ZForm>
    </Section>
  )
}

const payrollSchema = z.object({
  ot_multiplier: num("Overtime multiplier").min(1, "At least 1×").max(5, "At most 5×"),
  ot_divisor_hours: count("Monthly hours", 100, 300),
  ot_daily_cap: num("Daily overtime cap").gt(0, "More than 0").max(12, "At most 12 h"),
  unpaid_divisor_days: count("Days per month", 26, 31),
  basic_min_pct: count("Minimum basic", 0, 100),
  tds_monthly_threshold: positive("TDS threshold"),
  tds_rate_pct: num("TDS rate").min(0, "Can’t be negative").max(30, "At most 30 %"),
})

function PayrollTab() {
  const db = useDB()
  const run = useRun()
  const pick = (x: HrSettings) => ({ ot_multiplier: x.ot_multiplier, ot_divisor_hours: x.ot_divisor_hours, ot_daily_cap: x.ot_daily_cap, unpaid_divisor_days: x.unpaid_divisor_days, basic_min_pct: x.basic_min_pct, tds_monthly_threshold: x.tds_monthly_threshold, tds_rate_pct: x.tds_rate_pct })
  const form = useZodForm(payrollSchema, pick(settingsOf(db)))
  const [mult, hours] = form.watch(["ot_multiplier", "ot_divisor_hours"])
  return (
    <Section title="Overtime, payroll & tax" description="Applied when overtime is recorded and when a payroll run is generated.">
      <ZForm form={form} className="grid gap-4 sm:grid-cols-3" onSubmit={(x) => run((p) => saveHrSettings(x, p), "Payroll rules saved")}>
        <ZInput name="ot_multiplier" label="Overtime pay (× basic hourly)" type="number" step="0.25" min={1} placeholder="2" />
        <ZInput name="ot_divisor_hours" label="Monthly hours for hourly rate" type="number" min={100} placeholder="208" hint="Basic ÷ this = hourly rate" />
        <ZInput name="ot_daily_cap" label="Daily overtime cap (hours)" type="number" step="0.5" min={0} placeholder="6" />
        <ZInput name="unpaid_divisor_days" label="Days per month (deductions)" type="number" min={26} placeholder="30" hint="Gross ÷ this per absent / unpaid day" />
        <ZInput name="basic_min_pct" label="Minimum basic (% of gross)" type="number" min={0} max={100} placeholder="50" />
        <div />
        <ZInput name="tds_monthly_threshold" label="TDS applies above (৳ / month)" type="number" min={0} placeholder="41667" />
        <ZInput name="tds_rate_pct" label="TDS rate (%)" type="number" step="0.5" min={0} placeholder="5" />
        <p className="self-end pb-2 text-xs text-muted-foreground">
          Example: basic ৳36,000 → ৳{Number(mult) > 0 && Number(hours) > 0 ? Math.round((36000 / Number(hours)) * Number(mult)).toLocaleString("en-IN") : "—"} per overtime hour.
        </p>
        <SaveBar onReset={() => form.reset(pick(DEFAULT_HR_SETTINGS))} />
      </ZForm>
    </Section>
  )
}

const claimsSchema = z.object({
  expense_receipt_over: num("Receipt threshold").min(0, "Can’t be negative"),
  expense_max: positive("Maximum claim"),
  loan_max_pct: count("Maximum instalment", 1, 100),
  loan_max_instalments: count("Maximum instalments", 1, 120),
})

function ClaimsTab() {
  const db = useDB()
  const run = useRun()
  const pick = (x: HrSettings) => ({ expense_receipt_over: x.expense_receipt_over, expense_max: x.expense_max, loan_max_pct: x.loan_max_pct, loan_max_instalments: x.loan_max_instalments })
  const form = useZodForm(claimsSchema, pick(settingsOf(db)))
  return (
    <Section title="Expense claims & loans" description="Limits checked when an employee submits an expense claim or asks for a loan / salary advance.">
      <ZForm form={form} className="grid gap-4 sm:grid-cols-4" onSubmit={(x) => run((p) => saveHrSettings(x, p), "Limits saved")}>
        <ZInput name="expense_receipt_over" label="Receipt needed above (৳)" type="number" min={0} placeholder="5000" />
        <ZInput name="expense_max" label="Maximum single claim (৳)" type="number" min={0} placeholder="500000" />
        <ZInput name="loan_max_pct" label="Max instalment (% of gross)" type="number" min={1} max={100} placeholder="40" />
        <ZInput name="loan_max_instalments" label="Max instalments (months)" type="number" min={1} placeholder="36" />
        <SaveBar onReset={() => form.reset(pick(DEFAULT_HR_SETTINGS))} />
      </ZForm>
    </Section>
  )
}

/* ---------------- holiday calendar (moved here from Attendance) ---------------- */

function HolidaysPanel() {
  const db = useDB()
  const [holiday, setHoliday] = useState<HrHoliday | "new" | null>(null)
  const today = nowISO().slice(0, 10)
  const holidays = [...db.hr_holidays].sort((a, b) => a.date.localeCompare(b.date))
  const cols: Column<HrHoliday>[] = [
    { key: "d", header: "Date", cell: (h) => <span className={h.date < today ? "text-muted-foreground" : ""}>{fmtDate(h.date)}</span>, value: (h) => h.date },
    { key: "n", header: "Holiday", cell: (h) => h.name, value: (h) => h.name },
    { key: "k", header: "Type", cell: (h) => <StatusBadge value={h.kind} tone={h.kind === "PUBLIC" ? "blue" : "violet"} />, value: (h) => h.kind },
    {
      key: "a",
      header: "",
      noExport: true,
      cell: (h) => (
        <Can cap="hr.manage">
          <span className="flex justify-end gap-0.5">
            <Button size="xs" variant="ghost" onClick={() => setHoliday(h)}><PencilIcon /></Button>
            <DeleteButton what={h.name} action={(p) => deleteHoliday(h.id, p)} />
          </span>
        </Can>
      ),
    },
  ]
  return (
    <Section title="Holiday calendar" description={`${holidays.filter((h) => h.date >= today).length} upcoming · attendance isn’t expected on these days`} action={<Can cap="hr.manage"><Button size="sm" variant="outline" onClick={() => setHoliday("new")}><PlusIcon /> Add holiday</Button></Can>} contentClassName="px-0">
      <DataTable rows={holidays} columns={cols} rowKey={(h) => h.id} exportName="holidays" pageSize={12} />
      <FormDialog open={!!holiday} onOpenChange={(o) => !o && setHoliday(null)} title={holiday && holiday !== "new" ? "Edit holiday" : "Add holiday"}>
        {(close) => holiday && <HolidayForm h={holiday === "new" ? null : holiday} close={close} />}
      </FormDialog>
    </Section>
  )
}

const holSchema = z.object({ date: isoDate("Date"), name: text("Holiday name", 3, 80), kind: z.enum(["PUBLIC", "COMPANY"]) })

function HolidayForm({ h, close }: { h: HrHoliday | null; close: () => void }) {
  const run = useRun()
  const form = useZodForm(holSchema, h ? { date: h.date, name: h.name, kind: h.kind } : { date: "", name: "", kind: "PUBLIC" })
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => saveHoliday(v, h?.id ?? null, p), h ? "Holiday updated" : "Holiday added")) close() }}>
      <ZInput name="date" label="Date" type="date" />
      <ZSelect name="kind" label="Type" options={[{ value: "PUBLIC", label: "Public holiday" }, { value: "COMPANY", label: "Company holiday" }]} />
      <ZInput name="name" label="Holiday name" className="sm:col-span-2" placeholder="e.g. Victory Day" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>{h ? "Save changes" : "Add holiday"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
