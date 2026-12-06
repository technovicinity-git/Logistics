"use client"

import { useState } from "react"
import { PencilIcon, PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { deleteDepartment, deleteDesignation, saveDepartment, saveDesignation } from "@/lib/hrm"
import type { HrDepartment, HrDesignation } from "@/lib/hrm-types"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { PageHeader, Section, Stat } from "@/components/erp/ui"
import { DataTable, type Column } from "@/components/erp/data-table"
import { DeleteButton, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZCombobox, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { optText, pick, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function DepartmentsView() {
  return (
    <HrmPage>
      <Departments />
    </HrmPage>
  )
}

const GRADES = ["M1", "M2", "E1", "E2", "E3"]

function Departments() {
  const db = useDB()
  const ix = useIndex()
  const [dep, setDep] = useState<HrDepartment | "new" | null>(null)
  const [dsg, setDsg] = useState<HrDesignation | "new" | null>(null)
  const active = db.employees.filter((e) => e.status === "ACTIVE")
  const headcount = (name: string) => active.filter((e) => e.department === name).length

  const dcols: Column<HrDepartment>[] = [
    { key: "n", header: "Department", cell: (d) => <><span className="font-medium">{d.name}</span>{d.description && <span className="block text-xs text-muted-foreground">{d.description}</span>}</>, value: (d) => d.name },
    { key: "h", header: "Head", cell: (d) => ix.employee.get(d.head_id ?? "")?.name ?? <span className="text-muted-foreground">—</span>, value: (d) => ix.employee.get(d.head_id ?? "")?.name },
    { key: "c", header: "Employees", align: "right", cell: (d) => headcount(d.name), value: (d) => headcount(d.name) },
    { key: "g", header: "Designations", align: "right", cell: (d) => db.hr_designations.filter((x) => x.department_id === d.id).length, value: (d) => db.hr_designations.filter((x) => x.department_id === d.id).length },
    {
      key: "a",
      header: "",
      noExport: true,
      cell: (d) => (
        <Can cap="hr.manage">
          <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" variant="ghost" onClick={() => setDep(d)}><PencilIcon /> Edit</Button>
            <DeleteButton what={d.name} action={(p) => deleteDepartment(d.id, p)} />
          </span>
        </Can>
      ),
    },
  ]
  const gcols: Column<HrDesignation>[] = [
    { key: "n", header: "Designation", cell: (d) => <span className="font-medium">{d.name}</span>, value: (d) => d.name },
    { key: "d", header: "Department", cell: (d) => db.hr_departments.find((x) => x.id === d.department_id)?.name ?? "—", value: (d) => db.hr_departments.find((x) => x.id === d.department_id)?.name },
    { key: "g", header: "Grade", cell: (d) => d.grade, value: (d) => d.grade },
    { key: "c", header: "Employees", align: "right", cell: (d) => active.filter((e) => e.designation === d.name).length, value: (d) => active.filter((e) => e.designation === d.name).length },
    {
      key: "a",
      header: "",
      noExport: true,
      cell: (d) => (
        <Can cap="hr.manage">
          <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" variant="ghost" onClick={() => setDsg(d)}><PencilIcon /> Edit</Button>
            <DeleteButton what={d.name} action={(p) => deleteDesignation(d.id, p)} />
          </span>
        </Can>
      ),
    },
  ]

  return (
    <>
      <PageHeader eyebrow="HRM" title="Departments & designations" description="The organisation structure: departments with their heads, and the designations (job titles and grades) used on employee records." />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Departments" value={db.hr_departments.length} />
        <Stat label="Designations" value={db.hr_designations.length} />
        <Stat label="Active employees" value={active.length} />
        <Stat label="Without a head" value={db.hr_departments.filter((d) => !d.head_id).length} tone={db.hr_departments.some((d) => !d.head_id) ? "warning" : "default"} />
      </div>
      <Section title="Departments" className="mb-4" contentClassName="px-0" action={<Can cap="hr.manage"><Button size="sm" onClick={() => setDep("new")}><PlusIcon /> Add department</Button></Can>}>
        <DataTable rows={db.hr_departments} columns={dcols} rowKey={(d) => d.id} search={(d) => d.name} exportName="departments" />
      </Section>
      <Section title="Designations" contentClassName="px-0" action={<Can cap="hr.manage"><Button size="sm" onClick={() => setDsg("new")}><PlusIcon /> Add designation</Button></Can>}>
        <DataTable
          rows={db.hr_designations}
          columns={gcols}
          rowKey={(d) => d.id}
          search={(d) => d.name}
          filters={[{ key: "d", label: "Department", options: db.hr_departments.map((x) => ({ value: x.id, label: x.name })), get: (d) => d.department_id }]}
          exportName="designations"
        />
      </Section>
      <FormDialog open={!!dep} onOpenChange={(o) => !o && setDep(null)} title={dep && dep !== "new" ? `Edit ${dep.name}` : "Add department"} description={dep && dep !== "new" ? "Renaming also renames it on every employee in it." : undefined}>
        {(close) => dep && <DepForm d={dep === "new" ? null : dep} close={close} />}
      </FormDialog>
      <FormDialog open={!!dsg} onOpenChange={(o) => !o && setDsg(null)} title={dsg && dsg !== "new" ? `Edit ${dsg.name}` : "Add designation"}>
        {(close) => dsg && <DsgForm d={dsg === "new" ? null : dsg} close={close} />}
      </FormDialog>
    </>
  )
}

const depSchema = z.object({ name: text("Department name", 2, 60), head_id: z.string(), description: optText("Description", 200) })

function DepForm({ d, close }: { d: HrDepartment | null; close: () => void }) {
  const db = useDB()
  const run = useRun()
  const form = useZodForm(depSchema, d ? { name: d.name, head_id: d.head_id ?? "", description: d.description } : { name: "", head_id: "", description: "" })
  const heads = [{ value: "", label: "— No head yet —" }, ...db.employees.filter((e) => e.status === "ACTIVE" && e.type === "STAFF").sort((a, b) => a.name.localeCompare(b.name)).map((e) => ({ value: e.id, label: `${e.name} · ${e.designation}` }))]
  return (
    <ZForm form={form} className="grid gap-3" onSubmit={async (v) => { if (await run((p) => saveDepartment({ ...v, head_id: v.head_id || null }, d?.id ?? null, p), d ? "Department updated" : "Department added")) close() }}>
      <ZInput name="name" label="Department name" placeholder="e.g. Customs & Compliance" />
      <ZCombobox name="head_id" label="Department head" placeholder="Search staff…" options={heads} />
      <ZTextarea name="description" label="Description" placeholder="What the department does" />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>{d ? "Save changes" : "Add department"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

const dsgSchema = z.object({ name: text("Designation", 2, 80), department_id: pick("Department"), grade: pick("Grade") })

function DsgForm({ d, close }: { d: HrDesignation | null; close: () => void }) {
  const db = useDB()
  const run = useRun()
  const form = useZodForm(dsgSchema, d ? { name: d.name, department_id: d.department_id, grade: d.grade } : { name: "", department_id: "", grade: "E1" })
  return (
    <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={async (v) => { if (await run((p) => saveDesignation(v, d?.id ?? null, p), d ? "Designation updated" : "Designation added")) close() }}>
      <ZInput name="name" label="Designation" className="sm:col-span-2" placeholder="e.g. Senior Freight Coordinator" />
      <ZSelect name="department_id" label="Department" placeholder="Choose…" options={db.hr_departments.map((x) => ({ value: x.id, label: x.name }))} />
      <ZSelect name="grade" label="Grade" options={GRADES.map((g) => ({ value: g, label: g }))} />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>{d ? "Save changes" : "Add designation"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
