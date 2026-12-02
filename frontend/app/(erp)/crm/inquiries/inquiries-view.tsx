"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { PlusIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { chargeable, createInquiry } from "@/lib/crm"
import { reference } from "@/lib/seed"
import { fmtDate, MODE_LABEL, labelize, num } from "@/lib/format"
import type { Direction, Inquiry, Mode } from "@/lib/types"
import { Guard, useSession, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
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

function NewInquiryDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const router = useRouter()
  const { perms } = useSession()
  const customers = db.parties.filter((p) => p.type === "CUSTOMER" && perms!.user.branch_ids.includes(p.branch_id))
  const branches = reference.branches.filter((b) => perms!.user.branch_ids.includes(b.id))
  const [f, setF] = useState({
    customer_id: customers[0]?.id ?? "",
    lead_name: "",
    branch_id: branches[0]?.id ?? "",
    direction: "IMPORT" as Direction,
    mode: "SEA_FCL" as Mode,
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
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }))
  const ch = chargeable(f.mode, f.gross_weight_kg, f.volume_cbm)
  const ports = reference.ports.filter((p) => (f.mode === "AIR" ? p.type === "AIR" : f.mode === "LAND" ? p.type === "LAND" : p.type === "SEA" || p.type === "ICD"))
  const tariffs = db.hs_tariffs.filter((t, i, a) => a.findIndex((x) => x.hs_code === t.hs_code) === i)
  const valid = f.commodity.trim().length > 2 && /^\d{8}$/.test(f.hs_code) && (f.customer_id || f.lead_name.trim())

  const submit = async () => {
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
      onOpenChange(false)
      router.push(`/crm/inquiries/${newId}`)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New inquiry</DialogTitle>
          <DialogDescription>Step 1 · capture the cargo profile. Pricing builds the cost sheet from it in Step 2.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Fld label="Customer">
            <NativeSelect className="w-full" value={f.customer_id} onChange={(e) => set("customer_id", e.target.value)}>
              {customers.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>
              ))}
              <NativeSelectOption value="">— New lead (no KYC yet) —</NativeSelectOption>
            </NativeSelect>
          </Fld>
          {f.customer_id ? (
            <Fld label="Branch">
              <NativeSelect className="w-full" value={f.branch_id} onChange={(e) => set("branch_id", e.target.value)}>
                {branches.map((b) => (
                  <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>
                ))}
              </NativeSelect>
            </Fld>
          ) : (
            <Fld label="Lead name">
              <Input value={f.lead_name} onChange={(e) => set("lead_name", e.target.value)} placeholder="Company name" />
            </Fld>
          )}
          <Fld label="Direction">
            <NativeSelect className="w-full" value={f.direction} onChange={(e) => { const d = e.target.value as Direction; setF((x) => ({ ...x, direction: d, origin: d === "IMPORT" ? ORIGINS[0] : DESTS[0] })) }}>
              <NativeSelectOption value="IMPORT">Import</NativeSelectOption>
              <NativeSelectOption value="EXPORT">Export</NativeSelectOption>
            </NativeSelect>
          </Fld>
          <Fld label="Mode">
            <NativeSelect
              className="w-full"
              value={f.mode}
              onChange={(e) => {
                const m = e.target.value as Mode
                setF((x) => ({ ...x, mode: m, destination: m === "AIR" ? "BDDAC" : m === "LAND" ? "BDBEN" : "BDCGP" }))
              }}
            >
              {(["SEA_FCL", "SEA_LCL", "AIR", "LAND"] as Mode[]).map((m) => (
                <NativeSelectOption key={m} value={m}>{MODE_LABEL[m]}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Fld>
          <Fld label={f.direction === "IMPORT" ? "Origin (foreign)" : "Destination (foreign)"}>
            <NativeSelect className="w-full" value={f.origin} onChange={(e) => set("origin", e.target.value)}>
              {(f.direction === "IMPORT" ? ORIGINS : DESTS).map((c) => (
                <NativeSelectOption key={c} value={c}>{placeName(ix, c)} ({c})</NativeSelectOption>
              ))}
            </NativeSelect>
          </Fld>
          <Fld label="Bangladesh port">
            <NativeSelect className="w-full" value={f.destination} onChange={(e) => set("destination", e.target.value)}>
              {ports.map((p) => (
                <NativeSelectOption key={p.code} value={p.code}>{p.name}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Fld>
          <Fld label="Commodity">
            <Input value={f.commodity} onChange={(e) => set("commodity", e.target.value)} placeholder="e.g. Cotton yarn" />
          </Fld>
          <Fld label="HS code (8-digit)">
            <Input list="hs-list" value={f.hs_code} onChange={(e) => set("hs_code", e.target.value.replace(/\D/g, "").slice(0, 8))} inputMode="numeric" className="font-mono" />
            <datalist id="hs-list">
              {tariffs.map((t) => (
                <option key={t.hs_code} value={t.hs_code}>{t.description}</option>
              ))}
            </datalist>
          </Fld>
          <Fld label="Incoterm">
            <NativeSelect className="w-full" value={f.incoterm} onChange={(e) => set("incoterm", e.target.value)}>
              {["EXW", "FCA", "FOB", "CFR", "CIF", "DAP", "DDP"].map((t) => (
                <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Fld>
          <Fld label="Cargo value (USD)">
            <Input type="number" min={0} value={f.cargo_value_usd} onChange={(e) => set("cargo_value_usd", Number(e.target.value))} />
          </Fld>
          <Fld label="Packages">
            <Input type="number" min={1} value={f.packages} onChange={(e) => set("packages", Number(e.target.value))} />
          </Fld>
          <Fld label="Gross weight (kg)">
            <Input type="number" min={0} value={f.gross_weight_kg} onChange={(e) => set("gross_weight_kg", Number(e.target.value))} />
          </Fld>
          <Fld label="Volume (CBM)">
            <Input type="number" min={0} step="0.01" value={f.volume_cbm} onChange={(e) => set("volume_cbm", Number(e.target.value))} />
          </Fld>
          {f.mode === "SEA_FCL" ? (
            <Fld label="Containers">
              <div className="flex gap-2">
                <Input type="number" min={1} className="w-20" value={f.container_count} onChange={(e) => set("container_count", Number(e.target.value))} />
                <NativeSelect className="flex-1" value={f.container_type} onChange={(e) => set("container_type", e.target.value)}>
                  {["20GP", "40GP", "40HC", "20RF", "40RF"].map((t) => (
                    <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
            </Fld>
          ) : (
            <div className="rounded-lg bg-muted/60 p-2.5 text-xs">
              <div className="text-muted-foreground">Chargeable weight (FR-CRM-002)</div>
              <div className="mt-0.5 text-sm font-semibold tabular">{ch.chargeable != null ? `${num(ch.chargeable, 2)} ${f.mode === "SEA_LCL" ? "kg W/M" : "kg"}` : "—"}</div>
              <div className="text-muted-foreground">
                {ch.volumetric != null ? `Volumetric ${num(ch.volumetric, 2)} kg · ${ch.basis}` : ch.basis}
              </div>
            </div>
          )}
          <div className="col-span-2 flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.warehousing} onCheckedChange={(v) => set("warehousing", v)} /> Warehousing required
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={f.bonded} onCheckedChange={(v) => set("bonded", v)} /> Bonded (UD/UP)
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!valid} onClick={submit}>Log inquiry</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Fld({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs">{label}</Label>
      {children}
    </div>
  )
}
