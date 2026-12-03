"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { chargeable, createInquiry } from "@/lib/crm"
import { reference } from "@/lib/seed"
import { fmtDate, MODE_LABEL, labelize, num } from "@/lib/format"
import type { Inquiry, Mode } from "@/lib/types"
import { Guard, useSession, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZSwitch } from "@/components/erp/rhf"
import { count, hsCode, optText, pick, positive, text, z } from "@/lib/validation"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function InquiriesView() {
  return (
    <Guard cap="crm.inquiry.view" module="M1">
      <Inquiries />
    </Guard>
  )
}

function Inquiries() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const [open, setOpen] = useState(false)
  const rows = useMemo(() => db.inquiries.filter((i) => perms!.user.branch_ids.includes(i.branch_id)), [db.inquiries, perms])
  const counts = (s: string) => rows.filter((r) => r.status === s).length
  const won = counts("WON")
  const decided = won + counts("LOST")

  const columns: Column<Inquiry>[] = [
    { key: "no", header: "Inquiry", cell: (r) => <Mono>{r.inq_no}</Mono>, value: (r) => r.inq_no },
    { key: "cust", header: "Customer / lead", cell: (r) => <span className="font-medium">{ix.party.get(r.customer_id ?? "")?.name ?? <span className="italic">{r.lead_name} (lead)</span>}</span>, value: (r) => ix.party.get(r.customer_id ?? "")?.name ?? r.lead_name },
    { key: "mode", header: "Service", cell: (r) => <span className="whitespace-nowrap">{r.direction === "IMPORT" ? "Imp" : "Exp"} · {MODE_LABEL[r.mode]}</span>, value: (r) => `${r.direction} ${r.mode}` },
    { key: "lane", header: "Lane", cell: (r) => <span className="whitespace-nowrap">{placeName(ix, r.origin)} → {placeName(ix, r.destination)}</span>, value: (r) => `${r.origin}-${r.destination}` },
    { key: "com", header: "Commodity", cell: (r) => <span className="line-clamp-1 max-w-48">{r.commodity}</span>, value: (r) => r.commodity },
    { key: "load", header: "Load", cell: (r) => (r.containers.length ? r.containers.map((c) => `${c.count}×${c.type}`).join(", ") : `${num(r.chargeable_weight_kg ?? r.gross_weight_kg)} kg ch.`), value: (r) => r.gross_weight_kg },
    { key: "branch", header: "Branch", cell: (r) => ix.branch.get(r.branch_id)?.code, value: (r) => ix.branch.get(r.branch_id)?.code },
    { key: "at", header: "Received", cell: (r) => <span className="whitespace-nowrap">{fmtDate(r.created_at)}</span>, value: (r) => r.created_at },
    { key: "status", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 1"
        title="Inquiries"
        description="Customer inquiry intake: cargo, lane, mode and service scope. Chargeable weight is computed on entry (FR-CRM-001/002)."
        actions={
          <Can cap={["crm.inquiry.create"]}>
            <Button onClick={() => setOpen(true)}>
              <PlusIcon /> New inquiry
            </Button>
          </Can>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="New" value={counts("NEW")} />
        <Stat label="In costing" value={counts("COSTING")} />
        <Stat label="Quoted" value={counts("QUOTED")} />
        <Stat label="Won" value={won} tone="good" />
        <Stat label="Win rate" value={decided ? `${Math.round((won / decided) * 100)}%` : "—"} hint={`${won} of ${decided} decided`} />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/crm/inquiries/${r.id}`}
        search={(r) => `${r.inq_no} ${ix.party.get(r.customer_id ?? "")?.name ?? r.lead_name} ${r.commodity} ${r.hs_code} ${r.origin} ${r.destination}`}
        filters={[
          { key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "mode", label: "Mode", options: opts(rows.map((r) => r.mode), (v) => MODE_LABEL[v]), get: (r) => r.mode },
          { key: "dir", label: "Direction", options: opts(rows.map((r) => r.direction), labelize), get: (r) => r.direction },
        ]}
        exportName="inquiries"
      />
      <NewInquiryDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

const ORIGINS = ["CNSHA", "CNNGB", "CNTAO", "SGSIN", "INNSA", "INBOM", "AUMEL", "DEHAM", "HKHKG", "MYPKG"]
const DESTS = ["DEHAM", "NLRTM", "ESBCN", "USNYC", "GBLHR", "INCCU"]

const INCOTERMS = ["EXW", "FCA", "FOB", "CFR", "CIF", "DAP", "DDP"] as const
const CONTAINER_TYPES = ["20GP", "40GP", "40HC", "20RF", "40RF"] as const

const inquirySchema = z
  .object({
    customer_id: z.string(),
    lead_name: optText("Lead name", 120),
    branch_id: pick("Branch"),
    direction: z.enum(["IMPORT", "EXPORT"]),
    mode: z.enum(["SEA_FCL", "SEA_LCL", "AIR", "LAND"]),
    incoterm: z.enum(INCOTERMS),
    origin: pick("Origin"),
    destination: pick("Bangladesh port"),
    commodity: text("Commodity", 3, 120),
    hs_code: hsCode,
    packages: count("Packages", 1),
    gross_weight_kg: positive("Gross weight"),
    volume_cbm: positive("Volume"),
    cargo_value_usd: positive("Cargo value"),
    container_type: z.enum(CONTAINER_TYPES),
    container_count: count("Containers", 1, 200),
    warehousing: z.boolean(),
    bonded: z.boolean(),
  })
  .refine((v) => !!v.customer_id || v.lead_name.length >= 3, { path: ["lead_name"], message: "Enter the lead’s company name (at least 3 characters)" })
type InquiryForm = z.output<typeof inquirySchema>

function NewInquiryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New inquiry</DialogTitle>
          <DialogDescription>Step 1 · capture the cargo profile. Pricing builds the cost sheet from it in Step 2.</DialogDescription>
        </DialogHeader>
        {open && <NewInquiryForm onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function NewInquiryForm({ onClose }: { onClose: () => void }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const router = useRouter()
  const { perms } = useSession()
  const customers = db.parties.filter((p) => p.type === "CUSTOMER" && perms!.user.branch_ids.includes(p.branch_id))
  const branches = reference.branches.filter((b) => perms!.user.branch_ids.includes(b.id))
  const form = useZodForm(inquirySchema, {
    customer_id: customers[0]?.id ?? "",
    lead_name: "",
    branch_id: branches[0]?.id ?? "",
    direction: "IMPORT",
    mode: "SEA_FCL",
    incoterm: "FOB",
    origin: "CNSHA",
    destination: "BDCGP",
    commodity: "",
    hs_code: "",
    packages: 100,
    gross_weight_kg: 5000,
    volume_cbm: 20,
    cargo_value_usd: 25000,
    container_type: "40HC",
    container_count: 1,
    warehousing: false,
    bonded: false,
  })
  const [customerId, direction, mode, gross, cbm] = form.watch(["customer_id", "direction", "mode", "gross_weight_kg", "volume_cbm"])
  const ch = chargeable(mode as Mode, Number(gross) || 0, Number(cbm) || 0)
  const ports = reference.ports.filter((p) => (mode === "AIR" ? p.type === "AIR" : mode === "LAND" ? p.type === "LAND" : p.type === "SEA" || p.type === "ICD"))
  const tariffs = db.hs_tariffs.filter((t, i, a) => a.findIndex((x) => x.hs_code === t.hs_code) === i)

  const submit = async (f: InquiryForm) => {
    let newId: string | null = null
    const ok = await run((p) => {
      const isFcl = f.mode === "SEA_FCL"
      const r = createInquiry(
        {
          customer_id: f.customer_id || null,
          lead_name: f.customer_id ? null : f.lead_name,
          branch_id: f.branch_id,
          direction: f.direction,
          mode: f.mode,
          incoterm: f.incoterm,
          origin: f.direction === "IMPORT" ? f.origin : f.destination,
          destination: f.direction === "IMPORT" ? f.destination : f.origin,
          commodity: f.commodity,
          hs_code: f.hs_code,
          packages: f.packages,
          gross_weight_kg: f.gross_weight_kg,
          net_weight_kg: Math.round(f.gross_weight_kg * 0.93),
          volume_cbm: f.volume_cbm,
          containers: isFcl ? [{ type: f.container_type, count: f.container_count }] : [],
          warehousing: f.warehousing,
          bonded: f.bonded,
          cargo_value_usd: f.cargo_value_usd,
        },
        p,
      )
      newId = r.id
      return r.error
    }, "Inquiry logged")
    if (ok && newId) {
      onClose()
      router.push(`/crm/inquiries/${newId}`)
    }
  }

  return (
    <ZForm form={form} onSubmit={submit} className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <ZSelect name="customer_id" label="Customer" options={[...customers.map((c) => ({ value: c.id, label: c.name })), { value: "", label: "— New lead (no KYC yet) —" }]} />
        {customerId ? (
          <ZSelect name="branch_id" label="Branch" options={branches.map((b) => ({ value: b.id, label: b.name }))} />
        ) : (
          <ZInput name="lead_name" label="Lead name" placeholder="Company name" />
        )}
        <ZSelect
          name="direction"
          label="Direction"
          options={[{ value: "IMPORT", label: "Import" }, { value: "EXPORT", label: "Export" }]}
          onValueChange={(d) => form.setValue("origin", d === "IMPORT" ? ORIGINS[0] : DESTS[0])}
        />
        <ZSelect
          name="mode"
          label="Mode"
          options={(["SEA_FCL", "SEA_LCL", "AIR", "LAND"] as Mode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          onValueChange={(m) => form.setValue("destination", m === "AIR" ? "BDDAC" : m === "LAND" ? "BDBEN" : "BDCGP")}
        />
        <ZSelect name="origin" label={direction === "IMPORT" ? "Origin (foreign)" : "Destination (foreign)"} options={(direction === "IMPORT" ? ORIGINS : DESTS).map((c) => ({ value: c, label: `${placeName(ix, c)} (${c})` }))} />
        <ZSelect name="destination" label="Bangladesh port" options={ports.map((p) => ({ value: p.code, label: p.name }))} />
        <ZInput name="commodity" label="Commodity" placeholder="e.g. Cotton yarn" />
        <ZInput name="hs_code" label="HS code (8-digit)" list="hs-list" inputMode="numeric" inputClassName="font-mono" transform={(v) => v.replace(/\D/g, "").slice(0, 8)} />
        <datalist id="hs-list">
          {tariffs.map((t) => (
            <option key={t.hs_code} value={t.hs_code}>{t.description}</option>
          ))}
        </datalist>
        <ZSelect name="incoterm" label="Incoterm" options={INCOTERMS.map((t) => ({ value: t, label: t }))} />
        <ZInput name="cargo_value_usd" label="Cargo value (USD)" type="number" min={0} />
        <ZInput name="packages" label="Packages" type="number" min={1} />
        <ZInput name="gross_weight_kg" label="Gross weight (kg)" type="number" min={0} />
        <ZInput name="volume_cbm" label="Volume (CBM)" type="number" min={0} step="0.01" />
        {mode === "SEA_FCL" ? (
          <div className="grid grid-cols-[5rem_1fr] gap-2">
            <ZInput name="container_count" label="Containers" type="number" min={1} />
            <ZSelect name="container_type" label="Type" options={CONTAINER_TYPES.map((t) => ({ value: t, label: t }))} />
          </div>
        ) : (
          <div className="rounded-lg bg-muted/60 p-2.5 text-xs">
            <div className="text-muted-foreground">Chargeable weight (FR-CRM-002)</div>
            <div className="mt-0.5 text-sm font-semibold tabular">{ch.chargeable != null ? `${num(ch.chargeable, 2)} ${mode === "SEA_LCL" ? "kg W/M" : "kg"}` : "—"}</div>
            <div className="text-muted-foreground">{ch.volumetric != null ? `Volumetric ${num(ch.volumetric, 2)} kg · ${ch.basis}` : ch.basis}</div>
          </div>
        )}
        <div className="col-span-2 flex flex-wrap gap-6 pt-1">
          <ZSwitch name="warehousing" label="Warehousing required" />
          <ZSwitch name="bonded" label="Bonded (UD/UP)" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <ZSubmit>Log inquiry</ZSubmit>
      </DialogFooter>
    </ZForm>
  )
}
