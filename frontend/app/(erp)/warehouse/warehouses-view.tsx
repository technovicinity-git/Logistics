"use client"

import { CheckCircle2Icon, XCircleIcon, CalendarClockIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { reference } from "@/lib/seed"
import { fmtDate, labelize, num, daysUntil } from "@/lib/format"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, Stat, Bar, KV, Money, StatusBadge } from "@/components/erp/ui"

export function WarehousesView() {
  return (
    <Guard cap="wms.view" module="M6">
      <Warehouses />
    </Guard>
  )
}

function Warehouses() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const list = db.warehouses.filter((w) => perms!.user.account_class === "INTERNAL" && (perms!.user.warehouse_ids.length === 0 || perms!.user.warehouse_ids.includes(w.id) || perms!.user.branch_ids.includes(w.branch_id)))
  const slots = list.reduce((s, w) => s + w.pallet_slots, 0)
  const used = list.reduce((s, w) => s + w.occupied_slots, 0)
  return (
    <>
      <PageHeader
        eyebrow="M6 · Warehouse"
        steps="Steps 23–25"
        title="Warehouses"
        description="General and bonded warehouses (SBW / GBW) with capacity, bond licence and the Customs Bond Management System compliance checks. Phase 6 runs only for jobs where warehousing is in scope."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Warehouses" value={list.length} hint={`${list.filter((w) => w.type !== "GENERAL").length} bonded`} />
        <Stat label="Pallet slots used" value={`${Math.round((used / (slots || 1)) * 100)}%`} hint={`${num(used)} of ${num(slots)}`} tone={used / slots > 0.85 ? "warning" : "default"} />
        <Stat label="Lots on hand" value={db.inventory_lots.filter((l) => list.some((w) => w.id === l.warehouse_id)).length} href="/warehouse/inventory" />
        <Stat label="Open GRN variances" value={db.grns.filter((g) => g.status === "VARIANCE_REVIEW").length} tone="warning" href="/warehouse/grn" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        {list.map((w) => {
          const occ = w.occupied_slots / w.pallet_slots
          const lic = w.bond_licence_expiry ? daysUntil(w.bond_licence_expiry) : null
          const checks: [string, boolean, string][] = w.type === "GENERAL" ? [] : [
            ["Bonded area matches licence", w.compliance.area_ok, w.compliance.area_ok ? "Verified" : "Mismatch"],
            ["Lease valid", (daysUntil(w.compliance.lease_until) ?? 0) > 0, `to ${fmtDate(w.compliance.lease_until)}`],
            ["Bank guarantee on file", !!w.compliance.guarantee_limit_bdt, w.compliance.guarantee_limit_bdt ? `৳${num(w.compliance.guarantee_limit_bdt)}` : "Missing"],
            ["Audited (last 2 years)", (w.compliance.audited_years ?? 0) >= 2, `${w.compliance.audited_years ?? 0} year(s)`],
          ]
          return (
            <Section key={w.id} title={w.name} description={`${w.code} · ${labelize(w.type)} · ${ix.branch.get(w.branch_id)?.name}`} action={<StatusBadge value={w.type === "GENERAL" ? "ACTIVE" : "BONDED"} tone={w.type === "GENERAL" ? "blue" : "violet"} label={w.type === "GENERAL" ? "General" : "Bonded"} />}>
              <div className="mb-3">
                <div className="mb-1 flex justify-between text-xs"><span>Pallet slots</span><span className="tabular">{num(w.occupied_slots)} / {num(w.pallet_slots)} ({Math.round(occ * 100)}%)</span></div>
                <Bar value={w.occupied_slots} max={w.pallet_slots} tone={occ > 0.85 ? "amber" : "blue"} />
              </div>
              <KV
                cols={2}
                items={[
                  ["Floor area", `${num(w.capacity_sqft)} sq ft`],
                  ["Volume", `${num(w.capacity_cbm)} CBM`],
                  ["Bond licence", w.bond_licence_no ?? "—"],
                  ["Licence expiry", w.bond_licence_expiry ? <span key="e" className={lic != null && lic <= 60 ? "text-amber-700" : ""}>{fmtDate(w.bond_licence_expiry)}</span> : "—"],
                  ["Customers", w.customers.map((k) => db.parties.find((x) => x.key === k)?.name.replace(/ (Ltd|Industries|Apparels|Mills).*$/, "")).filter(Boolean).join(", ") || "—"],
                  ["Address", w.address],
                ]}
              />
              {checks.length > 0 && (
                <ul className="mt-3 space-y-1 border-t pt-2 text-sm">
                  {checks.map(([l, ok, d]) => (
                    <li key={l} className="flex items-center gap-2">
                      {ok ? <CheckCircle2Icon className="size-4 text-emerald-600" aria-label="OK" /> : <XCircleIcon className="size-4 text-red-600" aria-label="Fail" />}
                      <span className="flex-1">{l}</span>
                      <span className="text-xs text-muted-foreground">{d}</span>
                    </li>
                  ))}
                </ul>
              )}
              {(w.compliance.machinery_notice_due || w.compliance.ownership_change_notice_due) && (
                <p className="mt-3 flex items-center gap-1.5 rounded-md bg-amber-50 p-2 text-xs text-amber-900">
                  <CalendarClockIcon className="size-3.5" aria-hidden />
                  {w.compliance.machinery_notice_due && `Machinery change notice to Customs due ${fmtDate(w.compliance.machinery_notice_due)}`}
                  {w.compliance.ownership_change_notice_due && ` Ownership change notice due ${fmtDate(w.compliance.ownership_change_notice_due)}`}
                </p>
              )}
            </Section>
          )
        })}
      </div>
      <Section title="Storage tariff" description="Billed into the Mushak 6.3 invoice as taxable warehousing services" className="mt-4">
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
          {reference.storage_rates.map((r) => (
            <li key={r.warehouse_type + r.basis} className="rounded-lg border p-2.5">
              <div className="text-xs text-muted-foreground">{labelize(r.warehouse_type)} · {labelize(r.basis)}</div>
              <div className="font-semibold"><Money value={r.rate_bdt} decimals={0} /></div>
            </li>
          ))}
        </ul>
      </Section>
    </>
  )
}
