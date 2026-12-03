"use client"

import { CheckIcon, CircleDashedIcon, EyeOffIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { submitCount } from "@/lib/wms"
import { approveWriteoff, writeoffSlot } from "@/lib/workflow"
import { fmtDate, num } from "@/lib/format"
import type { CycleCount } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Section } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { count, optText, z } from "@/lib/validation"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function CycleCountsView() {
  return (
    <Guard cap="wms.view" module="M6">
      <Counts />
    </Guard>
  )
}

function Counts() {
  const db = useDB()
  const rows = [...db.cycle_counts].sort((a, b) => b.scheduled_on.localeCompare(a.scheduled_on))
  return (
    <>
      <PageHeader
        eyebrow="M6 · Warehouse"
        steps="Step 24"
        title="Cycle counts"
        description="Blind counts (the counter never sees the system quantity). Any variance becomes a write-off that needs three sign-offs: Warehouse Manager, Compliance and Management. The Compliance and Management approvers must be different people from the counter (FR-WMS-007, SOD-07)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Scheduled" value={rows.filter((c) => c.status === "SCHEDULED").length} />
        <Stat label="Write-off pending" value={rows.filter((c) => c.status === "WRITE_OFF_PENDING").length} tone="warning" href="/approvals" />
        <Stat label="Reconciled" value={rows.filter((c) => c.status === "RECONCILED").length} tone="good" />
      </div>
      <div className="space-y-4">
        {rows.map((c) => (c.status === "SCHEDULED" ? <CountEntry key={c.id} cc={c} /> : <CountResult key={c.id} cc={c} />))}
      </div>
    </>
  )
}

const countSchema = z
  .object({
    lines: z.array(z.object({ lot_id: z.string(), system_qty: z.number(), counted_qty: count("Counted quantity", 0, 10_000_000) })),
    reason: optText("Reason", 500),
  })
  .refine((v) => v.lines.every((l) => l.counted_qty === l.system_qty) || v.reason.length >= 10, { path: ["reason"], message: "Counts differ: explain the variance (at least 10 characters)" })

function CountEntry({ cc }: { cc: CycleCount }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const lots = db.inventory_lots.filter((l) => l.warehouse_id === cc.warehouse_id)
  const form = useZodForm(countSchema, { lines: lots.map((l) => ({ lot_id: l.id, system_qty: l.qty_on_hand, counted_qty: Number.NaN })), reason: "" })
  const lines = form.watch("lines") ?? []
  const diff = lines.some((l) => Number.isFinite(l.counted_qty) && l.counted_qty !== l.system_qty)
  return (
    <Section title={<span className="flex items-center gap-2"><Mono>{cc.cc_no}</Mono><span className="text-sm font-normal text-muted-foreground">{ix.warehouse.get(cc.warehouse_id)?.name} · {fmtDate(cc.scheduled_on)}</span></span>} action={<StatusBadge value="SCHEDULED" />} contentClassName="px-0">
      <ZForm form={form} onSubmit={(v) => run((p) => submitCount(cc.id, v.lines.map((l) => ({ lot_id: l.lot_id, counted_qty: l.counted_qty })), v.reason, p), "Count submitted")}>
        <p className="flex items-center gap-1.5 px-4 pb-2 text-xs text-muted-foreground"><EyeOffIcon className="size-3.5" aria-hidden /> Blind count: system quantities are hidden until you submit.</p>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Bin</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Lot</TableHead>
              <TableHead className="pr-4 text-right">Counted</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lots.map((l, i) => (
              <TableRow key={l.id}>
                <TableCell className="pl-4"><Mono className="text-xs">{l.bin}</Mono></TableCell>
                <TableCell>{l.sku} <span className="text-xs text-muted-foreground">{l.description}</span></TableCell>
                <TableCell><Mono className="text-xs">{l.lot_no}</Mono></TableCell>
                <TableCell className="pr-4 text-right">
                  <ZInput name={`lines.${i}.counted_qty`} className="justify-items-end" type="number" min={0} inputMode="numeric" inputClassName="h-7 w-32 text-right tabular" aria-label={`Counted quantity for ${l.lot_no}`} placeholder={l.uom} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Can cap="wms.cycle_count.manage">
          <div className="flex flex-col gap-2 px-4 pt-3 sm:flex-row sm:items-start">
            <ZTextarea name="reason" className="flex-1" inputClassName="min-h-9" aria-label="Variance reason" placeholder={diff ? "Variance reason (required: counts differ)" : "Variance reason (needed only if counts differ)"} />
            <ZSubmit disabled={lots.length === 0}>Submit count</ZSubmit>
          </div>
        </Can>
      </ZForm>
    </Section>
  )
}

function CountResult({ cc }: { cc: CycleCount }) {
  const ix = useIndex()
  const run = useRun()
  const { perms, ownWork } = useSession()
  const mySlot = perms ? writeoffSlot(cc, perms) : "warehouse_mgr"
  const slots: [keyof CycleCount["approvals"], string][] = [["warehouse_mgr", "Warehouse Manager"], ["compliance", "Compliance"], ["management", "Management"]]
  return (
    <Section
      title={<span className="flex items-center gap-2"><Mono>{cc.cc_no}</Mono><span className="text-sm font-normal text-muted-foreground">{ix.warehouse.get(cc.warehouse_id)?.name} · {fmtDate(cc.scheduled_on)} · counted by {ix.user.get(cc.counted_by ?? "")?.name}</span></span>}
      action={<StatusBadge value={cc.status} />}
      contentClassName="px-0"
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Lot</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead className="text-right">System</TableHead>
            <TableHead className="text-right">Counted</TableHead>
            <TableHead className="pr-4 text-right">Variance</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {cc.lines.map((l) => {
            const lot = ix.inventory.get(l.lot_id)
            const v = l.counted_qty - l.system_qty
            return (
              <TableRow key={l.lot_id}>
                <TableCell className="pl-4"><Mono className="text-xs">{lot?.lot_no}</Mono></TableCell>
                <TableCell>{lot?.sku}</TableCell>
                <TableCell className="text-right tabular">{num(l.system_qty)}</TableCell>
                <TableCell className="text-right tabular">{num(l.counted_qty)}</TableCell>
                <TableCell className={v ? "pr-4 text-right font-medium text-red-700 tabular" : "pr-4 text-right tabular"}>{v ? `${v > 0 ? "+" : "−"}${num(Math.abs(v))}` : "—"}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {cc.reason && <p className="px-4 pt-2 text-xs">Reason: {cc.reason}</p>}
      {cc.status !== "SCHEDULED" && cc.lines.some((l) => l.counted_qty !== l.system_qty) && (
        <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
          {slots.map(([k, label]) => (
            <span key={k} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs">
              {cc.approvals[k] ? <CheckIcon className="size-3.5 text-emerald-600" aria-hidden /> : <CircleDashedIcon className="size-3.5 text-muted-foreground" aria-hidden />}
              {label}: {cc.approvals[k] ? ix.user.get(cc.approvals[k]!)?.name : "pending"}
            </span>
          ))}
          {cc.status === "WRITE_OFF_PENDING" && !cc.approvals[mySlot] && (
            <Can cap="wms.writeoff.approve">
              <Button size="sm" className="ml-auto" disabled={ownWork(cc.counted_by) && mySlot !== "warehouse_mgr"} onClick={() => run((p) => approveWriteoff(cc.id, p), "Write-off approval recorded")}>
                <CheckIcon /> Sign off as {slots.find(([k]) => k === mySlot)?.[1]}
              </Button>
            </Can>
          )}
        </div>
      )}
    </Section>
  )
}
