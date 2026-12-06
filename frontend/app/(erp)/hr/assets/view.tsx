"use client"

import { useState } from "react"
import { ArchiveXIcon, HistoryIcon, PencilIcon, PlusIcon, Undo2Icon, UserPlusIcon, WrenchIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { assignAsset, deleteAsset, saveAsset, setAssetStatus } from "@/lib/hrm"
import type { AssetCategory, HrAsset } from "@/lib/hrm-types"
import { fmtDate, fmtDateTime, labelize } from "@/lib/format"
import { useIndex } from "@/lib/lookups"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Mono, Money, PageHeader, StatusBadge, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { DeleteButton, EmpCell, EmployeePicker, FormDialog, HrmPage } from "@/components/erp/hrm-kit"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { optText, pastDate, pick, positive, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { DialogFooter } from "@/components/ui/dialog"

export function AssetsView() {
  return (
    <HrmPage>
      <Assets />
    </HrmPage>
  )
}

const CATEGORIES: AssetCategory[] = ["LAPTOP", "DESKTOP", "MOBILE", "VEHICLE", "FURNITURE", "EQUIPMENT", "OTHER"]
const TONE = { AVAILABLE: "green", ASSIGNED: "blue", IN_REPAIR: "amber", DISPOSED: "gray" } as const
type Mode = { kind: "edit"; a: HrAsset | null } | { kind: "assign"; a: HrAsset } | { kind: "status"; a: HrAsset; to: "AVAILABLE" | "IN_REPAIR" | "DISPOSED" } | { kind: "history"; a: HrAsset } | null

function Assets() {
  const db = useDB()
  const ix = useIndex()
  const [mode, setMode] = useState<Mode>(null)
  const rows = [...db.hr_assets].sort((a, b) => a.tag.localeCompare(b.tag))
  const live = rows.filter((r) => r.status !== "DISPOSED")

  const columns: Column<HrAsset>[] = [
    { key: "tag", header: "Asset", cell: (r) => <><Mono className="font-medium">{r.tag}</Mono><span className="block max-w-56 truncate text-xs">{r.name}</span></>, value: (r) => r.tag },
    { key: "cat", header: "Category", cell: (r) => labelize(r.category), value: (r) => r.category },
    { key: "sn", header: "Serial", cell: (r) => <Mono className="text-xs">{r.serial_no ?? "—"}</Mono>, value: (r) => r.serial_no },
    { key: "who", header: "Assigned to", cell: (r) => (r.assigned_to ? <EmpCell id={r.assigned_to} /> : <span className="text-xs text-muted-foreground">{r.location}</span>), value: (r) => (r.assigned_to ? ix.employee.get(r.assigned_to)?.name : "") },
    { key: "bought", header: "Purchased", cell: (r) => fmtDate(r.purchase_date), value: (r) => r.purchase_date },
    { key: "cost", header: "Cost", align: "right", cell: (r) => <Money value={r.cost_bdt} decimals={0} />, value: (r) => r.cost_bdt },
    { key: "st", header: "Status", cell: (r) => <StatusBadge value={r.status} tone={TONE[r.status]} />, value: (r) => r.status },
    {
      key: "act",
      header: "",
      noExport: true,
      cell: (r) => (
        <span className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Button size="xs" variant="ghost" title="History" onClick={() => setMode({ kind: "history", a: r })}><HistoryIcon /></Button>
          {r.status !== "DISPOSED" && (
            <Can cap="hr.manage">
              <Button size="xs" variant="ghost" title="Edit" onClick={() => setMode({ kind: "edit", a: r })}><PencilIcon /></Button>
              {r.status === "AVAILABLE" && <Button size="xs" variant="ghost" onClick={() => setMode({ kind: "assign", a: r })}><UserPlusIcon /> Assign</Button>}
              {r.status === "ASSIGNED" && <Button size="xs" variant="ghost" onClick={() => setMode({ kind: "status", a: r, to: "AVAILABLE" })}><Undo2Icon /> Return</Button>}
              {r.status === "IN_REPAIR" && <Button size="xs" variant="ghost" onClick={() => setMode({ kind: "status", a: r, to: "AVAILABLE" })}><Undo2Icon /> Back in store</Button>}
              {r.status !== "IN_REPAIR" && <Button size="xs" variant="ghost" title="Send for repair" onClick={() => setMode({ kind: "status", a: r, to: "IN_REPAIR" })}><WrenchIcon /></Button>}
              <Button size="xs" variant="ghost" title="Dispose" onClick={() => setMode({ kind: "status", a: r, to: "DISPOSED" })}><ArchiveXIcon /></Button>
              {r.history.length <= 1 && <DeleteButton what={r.tag} action={(p) => deleteAsset(r.id, p)} />}
            </Can>
          )}
        </span>
      ),
    },
  ]

  const statusTitle = mode?.kind === "status" ? { AVAILABLE: `Return ${mode.a.tag} to store`, IN_REPAIR: `Send ${mode.a.tag} for repair`, DISPOSED: `Dispose of ${mode.a.tag}` }[mode.to] : ""

  return (
    <>
      <PageHeader
        eyebrow="HRM"
        title="Company assets"
        description="Laptops, phones, vehicles, furniture and equipment: who holds what, where, and the full history of every hand-over, repair and disposal."
        actions={<Can cap="hr.manage"><Button onClick={() => setMode({ kind: "edit", a: null })}><PlusIcon /> Add asset</Button></Can>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Assets in use" value={live.length} hint={`${rows.length - live.length} disposed`} />
        <Stat label="Assigned" value={live.filter((r) => r.status === "ASSIGNED").length} />
        <Stat label="Available in store" value={live.filter((r) => r.status === "AVAILABLE").length} />
        <Stat label="Book value (cost)" value={<Money value={live.reduce((s, r) => s + r.cost_bdt, 0)} short />} hint={`${live.filter((r) => r.status === "IN_REPAIR").length} in repair`} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.tag} ${r.name} ${r.serial_no ?? ""} ${r.assigned_to ? ix.employee.get(r.assigned_to)?.name : ""}`}
        filters={[
          { key: "s", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "c", label: "Category", options: CATEGORIES.map((c) => ({ value: c, label: labelize(c) })), get: (r) => r.category },
        ]}
        exportName="assets"
      />
      <FormDialog open={mode?.kind === "edit"} onOpenChange={(o) => !o && setMode(null)} title={mode?.kind === "edit" && mode.a ? `Edit ${mode.a.tag}` : "Add asset"} description="The asset tag is given automatically.">
        {(close) => mode?.kind === "edit" && <AssetForm asset={mode.a} close={close} />}
      </FormDialog>
      <FormDialog open={mode?.kind === "assign"} onOpenChange={(o) => !o && setMode(null)} title={mode?.kind === "assign" ? `Assign ${mode.a.tag}` : ""} description={mode?.kind === "assign" ? mode.a.name : undefined}>
        {(close) => mode?.kind === "assign" && <AssignForm asset={mode.a} close={close} />}
      </FormDialog>
      <FormDialog open={mode?.kind === "status"} onOpenChange={(o) => !o && setMode(null)} title={statusTitle} description={mode?.kind === "status" ? mode.a.name : undefined}>
        {(close) => mode?.kind === "status" && <StatusForm asset={mode.a} to={mode.to} close={close} />}
      </FormDialog>
      <FormDialog open={mode?.kind === "history"} onOpenChange={(o) => !o && setMode(null)} title={mode?.kind === "history" ? `${mode.a.tag} history` : ""} description={mode?.kind === "history" ? mode.a.name : undefined}>
        {() =>
          mode?.kind === "history" && (
            <ol className="space-y-2 border-l pl-4 text-sm">
              {[...mode.a.history].reverse().map((h, i) => (
                <li key={i}>
                  <div>{h.event}</div>
                  <div className="text-xs text-muted-foreground">{fmtDateTime(h.at)} · {ix.user.get(h.by)?.name ?? "—"}</div>
                </li>
              ))}
            </ol>
          )
        }
      </FormDialog>
    </>
  )
}

const assetSchema = z.object({
  name: text("Asset name", 2, 120),
  category: z.enum(["LAPTOP", "DESKTOP", "MOBILE", "VEHICLE", "FURNITURE", "EQUIPMENT", "OTHER"]),
  serial_no: optText("Serial no.", 60),
  purchase_date: pastDate("Purchase date"),
  cost_bdt: positive("Cost").max(100_000_000, "Cost looks too large"),
  location: text("Location", 2, 80),
  notes: optText("Notes", 300),
})

function AssetForm({ asset, close }: { asset: HrAsset | null; close: () => void }) {
  const run = useRun()
  const form = useZodForm(assetSchema, asset
    ? { name: asset.name, category: asset.category, serial_no: asset.serial_no ?? "", purchase_date: asset.purchase_date, cost_bdt: asset.cost_bdt, location: asset.location, notes: asset.notes ?? "" }
    : { name: "", category: "LAPTOP", serial_no: "", purchase_date: "", cost_bdt: Number.NaN, location: "", notes: "" })
  return (
    <ZForm
      form={form}
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={async (v) => {
        const f = { ...v, serial_no: v.serial_no || null, notes: v.notes || null }
        if (await run((p) => saveAsset(f, asset?.id ?? null, p), asset ? "Asset updated" : "Asset added")) close()
      }}
    >
      <ZInput name="name" label="Asset name" className="sm:col-span-2" placeholder="e.g. Dell Latitude 5440 laptop" />
      <ZSelect name="category" label="Category" options={CATEGORIES.map((c) => ({ value: c, label: labelize(c) }))} />
      <ZInput name="serial_no" label="Serial no." placeholder="e.g. SN830001" inputClassName="font-mono" />
      <ZInput name="purchase_date" label="Purchase date" type="date" />
      <ZInput name="cost_bdt" label="Cost (৳)" type="number" min={0} placeholder="e.g. 128000" />
      <ZInput name="location" label="Location" className="sm:col-span-2" placeholder="e.g. Dhaka Head Office" />
      <ZTextarea name="notes" label="Notes" className="sm:col-span-2" placeholder="Warranty, condition…" />
      <DialogFooter className="sm:col-span-2">
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>{asset ? "Save changes" : "Add asset"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

const assignSchema = z.object({ employee_id: pick("Employee") })

function AssignForm({ asset, close }: { asset: HrAsset; close: () => void }) {
  const run = useRun()
  const form = useZodForm(assignSchema, { employee_id: "" })
  return (
    <ZForm form={form} className="grid gap-3" onSubmit={async (v) => { if (await run((p) => assignAsset(asset.id, v.employee_id, p), `${asset.tag} assigned`)) close() }}>
      <EmployeePicker />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit>Assign</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}

function StatusForm({ asset, to, close }: { asset: HrAsset; to: "AVAILABLE" | "IN_REPAIR" | "DISPOSED"; close: () => void }) {
  const run = useRun()
  const schema = z.object({ note: to === "DISPOSED" ? text("Reason", 5, 300) : optText("Note", 300) })
  const form = useZodForm(schema, { note: "" })
  return (
    <ZForm form={form} className="grid gap-3" onSubmit={async (v) => { if (await run((p) => setAssetStatus(asset.id, to, v.note, p), "Asset updated")) close() }}>
      <ZTextarea name="note" label={to === "DISPOSED" ? "Reason for disposal" : "Note"} placeholder={to === "DISPOSED" ? "e.g. Beyond economical repair; sold for scrap" : to === "IN_REPAIR" ? "e.g. Screen cracked — sent to vendor" : "e.g. Returned in good condition"} />
      <DialogFooter>
        <Button type="button" variant="outline" onClick={close}>Cancel</Button>
        <ZSubmit variant={to === "DISPOSED" ? "destructive" : "default"}>{to === "DISPOSED" ? "Dispose" : to === "IN_REPAIR" ? "Send for repair" : "Confirm"}</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
