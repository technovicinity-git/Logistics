"use client"

import { useState } from "react"
import { DownloadIcon, PlusIcon } from "lucide-react"
import { getDB, useDB, nowISO } from "@/lib/store"
import { addEmpDoc, deleteEmpDoc } from "@/lib/hrm"
import type { EmpDocKind, HrEmpDoc } from "@/lib/hrm-types"
import { ACCEPTED, getFile, MAX_BYTES, putFile } from "@/lib/file-vault"
import { fmtDate, labelize } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Mono, PageHeader, StatusBadge, Stat } from "@/components/erp/ui"
import { DataTable, type Column } from "@/components/erp/data-table"
import { DeleteButton, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { RequiredMark, useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { optText, orEmpty, isoDate, pick, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"
import { toast } from "@/components/ui/toast"

export function DocumentsView() {
  return (
    <HrmPage>
      <Documents />
    </HrmPage>
  )
}

const KINDS: EmpDocKind[] = ["NID", "CV", "CONTRACT", "CERTIFICATE", "PASSPORT", "DRIVING_LICENCE", "OTHER"]
const vaultKey = (id: string) => `empdoc:${id}`

function Documents() {
  const db = useDB()
  const ix = useIndex()
  const [adding, setAdding] = useState(false)
  const today = nowISO().slice(0, 10)
  const daysLeft = (d: string | null) => (d ? Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000) : null)
  const rows = [...db.hr_emp_docs].sort((a, b) => (a.expiry ?? "9999").localeCompare(b.expiry ?? "9999"))
  const expiring = rows.filter((r) => { const d = daysLeft(r.expiry); return d != null && d >= 0 && d <= 30 })
  const expired = rows.filter((r) => { const d = daysLeft(r.expiry); return d != null && d < 0 })

  const open = async (r: HrEmpDoc) => {
    const f = await getFile(vaultKey(r.id))
    if (!f) return toast.add({ title: "No stored copy", description: "This demo record has no file in this browser. Upload a new copy to keep one.", type: "error" })
    const url = URL.createObjectURL(f.blob)
    window.open(url, "_blank", "noopener")
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const columns: Column<HrEmpDoc>[] = [
    { key: "emp", header: "Employee", cell: (r) => <EmpCell id={r.employee_id} />, value: (r) => ix.employee.get(r.employee_id)?.name },
    { key: "k", header: "Document", cell: (r) => labelize(r.kind), value: (r) => r.kind },
    { key: "n", header: "Number", cell: (r) => <Mono className="text-xs">{r.number ?? "—"}</Mono>, value: (r) => r.number },
    { key: "f", header: "File", cell: (r) => <span className="block max-w-48 truncate text-xs text-muted-foreground" title={r.file_name}>{r.file_name}</span>, value: (r) => r.file_name },
    {
      key: "x",
      header: "Expiry",
      cell: (r) => {
        const d = daysLeft(r.expiry)
        if (d == null) return <span className="text-xs text-muted-foreground">No expiry</span>
        return <span className="text-xs">{fmtDate(r.expiry)} {d < 0 ? <StatusBadge value="EXPIRED" tone="red" /> : d <= 30 ? <StatusBadge value="EXPIRING" tone="amber" label={`${d} d left`} /> : null}</span>
      },
      value: (r) => r.expiry,
    },
    { key: "u", header: "Uploaded", cell: (r) => <span className="text-xs">{fmtDate(r.uploaded_at)}</span>, value: (r) => r.uploaded_at },
    {
      key: "a",
      header: "",
      noExport: true,
      cell: (r) => (
        <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="ghost" onClick={() => void open(r)}><DownloadIcon /> Open</Button>
          <Can cap="hr.manage"><DeleteButton what={`${labelize(r.kind)} of ${ix.employee.get(r.employee_id)?.name}`} action={(p) => deleteEmpDoc(r.id, p)} /></Can>
        </span>
      ),
    },
  ]

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Employee documents"
        description="NID, CV, employment contract, certificates, passport and driving licence for every employee, with expiry reminders 30 days ahead."
        actions={<Can cap="hr.manage"><Button onClick={() => setAdding(true)}><PlusIcon /> Upload document</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Documents on file" value={rows.length} />
        <Stat label="Employees covered" value={new Set(rows.map((r) => r.employee_id)).size} hint={`of ${db.employees.filter((e) => e.status === "ACTIVE").length} active`} />
        <Stat label="Expiring ≤ 30 days" value={expiring.length} tone={expiring.length ? "warning" : "default"} />
        <Stat label="Expired" value={expired.length} tone={expired.length ? "critical" : "default"} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${ix.employee.get(r.employee_id)?.name} ${r.kind} ${r.number ?? ""}`}
        filters={[{ key: "k", label: "Document", options: KINDS.map((k) => ({ value: k, label: labelize(k) })), get: (r) => r.kind }]}
        exportName="employee-documents"
      />
      <FormDialog open={adding} onOpenChange={setAdding} title="Upload employee document">
        {(close) => <UploadForm close={close} />}
      </FormDialog>
    </>
  )
}

const schema = z.object({ employee_id: pick("Employee"), kind: z.enum(["NID", "CV", "CONTRACT", "CERTIFICATE", "PASSPORT", "DRIVING_LICENCE", "OTHER"]), number: optText("Number", 40), expiry: orEmpty(isoDate("Expiry")) })

function UploadForm({ close }: { close: () => void }) {
  const db = useDB()
  const run = useRun()
  const [file, setFile] = useState<File | null>(null)
  const [fileErr, setFileErr] = useState<string | null>(null)
  const form = useZodForm(schema, { employee_id: "", kind: "NID", number: "", expiry: "" })
  return (
    <ZForm
      form={form}
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (v) => {
        if (!file) return setFileErr("Choose the file to upload")
        const before = new Set(db.hr_emp_docs.map((d) => d.id))
        if (!(await run((p) => addEmpDoc({ ...v, file_name: file.name }, p), "Document uploaded"))) return
        const created = getDB().hr_emp_docs.find((d) => !before.has(d.id))
        if (created) await putFile(vaultKey(created.id), file)
        close()
      }}
    >
      <div className="sm:col-span-2"><EmployeePicker /></div>
      <ZSelect name="kind" label="Document" options={KINDS.map((k) => ({ value: k, label: labelize(k) }))} />
      <ZInput name="number" label="Number (optional)" placeholder="e.g. NID / passport no." inputClassName="font-mono" />
      <ZInput name="expiry" label="Expiry (optional)" type="date" />
      <label className="grid gap-1.5 text-xs font-medium">
        <span>File<RequiredMark /></span>
        <input
          type="file"
          accept={ACCEPTED}
          className="text-xs file:mr-2 file:rounded-md file:border file:bg-muted file:px-2 file:py-1"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null
            setFileErr(f && f.size > MAX_BYTES ? "Maximum 25 MB" : null)
            setFile(f && f.size <= MAX_BYTES ? f : null)
          }}
        />
        {fileErr && <span role="alert" className="text-destructive">{fileErr}</span>}
      </label>
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Upload</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
