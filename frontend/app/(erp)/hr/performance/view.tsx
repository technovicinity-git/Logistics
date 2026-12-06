"use client"

import { useState } from "react"
import { PencilIcon, PlusIcon, StarIcon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { deleteAppraisal, saveAppraisal } from "@/lib/hrm"
import type { HrAppraisal } from "@/lib/hrm-types"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { PageHeader, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DeleteButton, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { pick, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function PerformanceView() {
  return (
    <HrmPage>
      <Performance />
    </HrmPage>
  )
}

const RATING = ["", "Needs improvement", "Below expectations", "Meets expectations", "Exceeds expectations", "Outstanding"]

function Stars({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${n} of 5`} title={RATING[n]}>
      {[1, 2, 3, 4, 5].map((i) => <StarIcon key={i} className={i <= n ? "size-3.5 fill-amber-400 text-amber-400" : "size-3.5 text-muted-foreground/40"} />)}
    </span>
  )
}

function Performance() {
  const db = useDB()
  const ix = useIndex()
  const [editing, setEditing] = useState<HrAppraisal | "new" | null>(null)
  const rows = [...db.hr_appraisals].sort((a, b) => b.period.localeCompare(a.period) || b.rating - a.rating)
  const year = String(Number(nowISO().slice(0, 4)) - 1)
  const lastYear = rows.filter((r) => r.period === year)
  const avg = lastYear.length ? lastYear.reduce((s, r) => s + r.rating, 0) / lastYear.length : 0

  const columns: Column<HrAppraisal>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "p", header: "Period", cell: (r) => r.period, value: (r) => r.period },
    { key: "r", header: "Rating", cell: (r) => <span className="text-xs"><Stars n={r.rating} /><span className="block text-muted-foreground">{RATING[r.rating]}</span></span>, value: (r) => r.rating },
    { key: "g", header: "Goals", cell: (r) => <span className="block max-w-60 truncate text-xs" title={r.goals}>{r.goals}</span>, value: (r) => r.goals },
    { key: "s", header: "Strengths / improve", cell: (r) => <span className="block max-w-56 text-xs"><span className="text-emerald-700 dark:text-emerald-400">+ {r.strengths}</span><span className="block text-amber-700 dark:text-amber-400">△ {r.improvements}</span></span> },
    { key: "rv", header: "Reviewer", cell: (r) => <span className="text-xs">{ix.user.get(r.reviewer_id)?.name ?? "—"}</span>, value: (r) => ix.user.get(r.reviewer_id)?.name },
    {
      key: "a",
      header: "",
      noExport: true,
      cell: (r) => (
        <Can cap="hr.manage">
          <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" variant="ghost" onClick={() => setEditing(r)}><PencilIcon /> Edit</Button>
            <DeleteButton what={`appraisal ${r.period}`} action={(p) => deleteAppraisal(r.id, p)} />
          </span>
        </Can>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Performance"
        description="Yearly appraisals: a 1–5 rating, the goals agreed for the year, strengths and areas to improve. One appraisal per employee per year."
        actions={<Can cap="hr.manage"><Button onClick={() => setEditing("new")}><PlusIcon /> New appraisal</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={`Appraised for ${year}`} value={lastYear.length} hint={`of ${db.employees.filter((e) => e.status === "ACTIVE" && e.type === "STAFF").length} staff`} />
        <Stat label="Average rating" value={avg ? avg.toFixed(1) : "—"} hint="out of 5" />
        <Stat label="Outstanding (5★)" value={lastYear.filter((r) => r.rating === 5).length} tone="good" />
        <Stat label="Needs support (≤ 2★)" value={lastYear.filter((r) => r.rating <= 2).length} tone={lastYear.some((r) => r.rating <= 2) ? "warning" : "default"} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.goals}`}
        filters={[{ key: "p", label: "Period", options: opts(rows.map((r) => r.period)), get: (r) => r.period }]}
        exportName="appraisals"
      />
      <FormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={editing && editing !== "new" ? "Edit appraisal" : "New appraisal"} wide>
        {(close) => editing && <AppraisalForm a={editing === "new" ? null : editing} close={close} />}
      </FormDialog>
    </>
  )
}

const schema = z.object({
  employee_id: pick("Employee"),
  period: z.string().regex(/^\d{4}$/, "Year as YYYY"),
  rating: z.enum(["1", "2", "3", "4", "5"]),
  goals: text("Goals", 5, 500),
  strengths: text("Strengths", 3, 300),
  improvements: text("Areas to improve", 3, 300),
})

function AppraisalForm({ a, close }: { a: HrAppraisal | null; close: () => void }) {
  const run = useRun()
  const form = useZodForm(schema, a ? { employee_id: a.employee_id, period: a.period, rating: String(a.rating) as "3", goals: a.goals, strengths: a.strengths, improvements: a.improvements } : { employee_id: "", period: "", rating: "3", goals: "", strengths: "", improvements: "" })
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => saveAppraisal({ ...v, rating: Number(v.rating) }, a?.id ?? null, p), a ? "Appraisal updated" : "Appraisal saved")) close() }}>
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZInput name="period" label="Year" placeholder="e.g. 2026" inputMode="numeric" maxLength={4} />
      <ZSelect name="rating" label="Rating" options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} ★ — ${RATING[n]}` }))} />
      <ZTextarea name="goals" label="Goals for the year" className="sm:col-span-2" placeholder="e.g. Cut GD lodgement time to under 2 days" />
      <ZTextarea name="strengths" label="Strengths" placeholder="e.g. Customer communication" />
      <ZTextarea name="improvements" label="Areas to improve" placeholder="e.g. Plan peak weeks earlier" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>{a ? "Save changes" : "Save appraisal"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
