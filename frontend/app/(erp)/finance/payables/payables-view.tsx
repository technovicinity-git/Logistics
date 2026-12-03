"use client"

import { useMemo } from "react"
import { BanknoteIcon, CheckIcon, CircleCheckIcon, CircleDashedIcon, DownloadIcon, ShieldCheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import Link from "next/link"
import { approveJobOverruns, approveVendorBill, payVendorBill, vendorBillBlocker, verifyVendorBill } from "@/lib/workflow"
import { fmtDate, labelize } from "@/lib/format"
import type { VendorBill } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function PayablesView() {
  return (
    <Guard cap="finance.ap.view" module="M7">
      <Payables />
    </Guard>
  )
}

function Match({ b }: { b: VendorBill }) {
  const items: [string, boolean][] = [["Rate card / work order", b.match.rate_card], ["Executed trip / POD / gate pass", b.match.execution], ["Vendor bill", b.match.bill]]
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={items.map(([l, ok]) => `${l}: ${ok ? "matched" : "open"}`).join(", ")}>
      {items.map(([l, ok]) => (ok ? <CircleCheckIcon key={l} className="size-4 text-emerald-600" aria-hidden /> : <CircleDashedIcon key={l} className="size-4 text-amber-600" aria-hidden />))}
      <span className="ml-1 text-xs text-muted-foreground">{items.filter(([, ok]) => ok).length}/3</span>
    </span>
  )
}

function Payables() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const { can, ownWork } = useSession()
  const rows = useMemo(() => db.vendor_bills.filter((b) => ids.has(b.job_id)).sort((a, b) => b.bill_no.localeCompare(a.bill_no)), [db.vendor_bills, ids])
  const approved = rows.filter((b) => b.status === "APPROVED")
  const openAp = rows.filter((b) => b.status !== "PAID" && b.status !== "REJECTED")

  const bankFile = () => {
    const head = "Beneficiary,Account ref,Amount (BDT),Narration,Bill,Job"
    const lines = approved.map((b) => [ix.party.get(b.vendor_id)?.name, b.vendor_ref, b.net_payable_bdt.toFixed(2), `${b.description} (TDS ${b.tds_bdt} / VDS ${b.vds_bdt} withheld)`, b.bill_no, ix.job.get(b.job_id)?.job_no].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    const url = URL.createObjectURL(new Blob([[head, ...lines].join("\n")], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `beftn-payment-file-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const columns: Column<VendorBill>[] = [
    { key: "no", header: "Bill", cell: (r) => <><Mono className="font-medium">{r.bill_no}</Mono><span className="block text-[11px] text-muted-foreground">Vendor ref {r.vendor_ref}</span></>, value: (r) => r.bill_no },
    { key: "vendor", header: "Vendor", cell: (r) => <><span className="block max-w-44 truncate">{ix.party.get(r.vendor_id)?.name}</span><Mono className="block text-[11px] text-muted-foreground">{ix.job.get(r.job_id)?.job_no}</Mono></>, value: (r) => ix.party.get(r.vendor_id)?.name },
    { key: "desc", header: "Description", cell: (r) => <span className="text-xs">{r.description}{r.trip_ids.length ? ` · ${r.trip_ids.map((t) => ix.trip.get(t)?.trip_no).join(", ")}` : ""}</span>, value: (r) => r.description },
    { key: "amt", header: "Gross", align: "right", cell: (r) => <Money value={r.amount_bdt} decimals={0} />, value: (r) => r.amount_bdt },
    { key: "net", header: "Net payable", align: "right", cell: (r) => <><Money value={r.net_payable_bdt} decimals={0} className="font-medium" />{r.tds_bdt + r.vds_bdt > 0 && <span className="block text-[11px] text-muted-foreground">TDS {r.tds_bdt.toLocaleString("en-IN")} · VDS {r.vds_bdt.toLocaleString("en-IN")}</span>}</>, value: (r) => r.net_payable_bdt },
    { key: "tds", header: "TDS", cell: () => null, value: (r) => r.tds_bdt, className: "hidden" },
    { key: "vds", header: "VDS", cell: () => null, value: (r) => r.vds_bdt, className: "hidden" },
    { key: "match", header: "3-way match", cell: (r) => <Match b={r} />, value: (r) => Number(r.match.rate_card) + Number(r.match.execution) + Number(r.match.bill) },
    { key: "status", header: "Status", cell: (r) => <><StatusBadge value={r.status} />{r.voucher_no && <Mono className="block text-[11px] text-muted-foreground">{r.voucher_no}</Mono>}</>, value: (r) => r.status },
    {
      key: "act",
      header: "",
      noExport: true,
      cell: (r) => {
        const block = vendorBillBlocker(db, r)
        if (block)
          return (
            <span className="flex max-w-64 flex-col items-end gap-1 text-right" onClick={(e) => e.stopPropagation()}>
              <span className="text-[11px] text-amber-700 dark:text-amber-400">{block.text}</span>
              {block.kind === "OVERRUN" ? (
                can("finance.overrun.approve") && <Button size="xs" variant="outline" onClick={() => run((p) => approveJobOverruns(r.job_id, p), "Overrun approved · you can approve the payment now")}><CheckIcon /> Approve overrun</Button>
              ) : (
                <Button size="xs" variant="ghost" nativeButton={false} render={<Link href="/transport/trips" />}>Open dispatch board</Button>
              )}
            </span>
          )
        return (
        <span className="flex justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {r.status === "RECEIVED" && can("finance.vendor_bill.prepare") && (
            <Button size="xs" variant="outline" onClick={() => run((p) => verifyVendorBill(r.id, p), "Bill verified against execution")}><ShieldCheckIcon /> Verify</Button>
          )}
          {r.status === "VERIFIED" && can("finance.vendor_bill.approve") && (
            <Button size="xs" disabled={ownWork(r.prepared_by)} title={ownWork(r.prepared_by) ? "You prepared this bill (SOD-04)" : undefined} onClick={() => run((p) => approveVendorBill(r.id, p), "Payment approved")}><CheckIcon /> Approve</Button>
          )}
          {r.status === "APPROVED" && can("finance.vendor_bill.approve") && (
            <Button size="xs" variant="outline" onClick={() => run((p) => payVendorBill(r.id, p), "Payment voucher issued")}><BanknoteIcon /> Pay</Button>
          )}
        </span>
        )
      },
    },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M7 · Finance"
        steps="Step 29"
        title="Payables & vouchers"
        description="Truck owners, shipping agents, CFS and labour contractors are paid only after a three-way match: rate card or work order ↔ executed trip, POD or gate pass ↔ vendor bill. TDS and VDS are withheld at source; whoever prepares a bill can’t approve its payment (FR-FIN-007, SOD-04)."
        actions={
          <Can cap="finance.vendor_bill.approve">
            <Button size="sm" variant="outline" disabled={!approved.length} onClick={bankFile}><DownloadIcon /> Bank file ({approved.length})</Button>
          </Can>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open payables" value={<Money value={openAp.reduce((s, b) => s + b.net_payable_bdt, 0)} short />} hint={`${openAp.length} bill(s)`} />
        <Stat label="Awaiting match / verification" value={rows.filter((b) => b.status === "RECEIVED").length} tone={rows.some((b) => b.status === "RECEIVED") ? "warning" : "default"} />
        <Stat label="Awaiting approval" value={rows.filter((b) => b.status === "VERIFIED").length} href="/approvals" />
        <Stat label="TDS + VDS withheld" value={<Money value={rows.reduce((s, b) => s + b.tds_bdt + b.vds_bdt, 0)} short />} hint="Payable to NBR" />
      </div>
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.bill_no} ${r.vendor_ref} ${ix.party.get(r.vendor_id)?.name} ${ix.job.get(r.job_id)?.job_no}`}
        filters={[
          { key: "s", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status },
          { key: "v", label: "Vendor", options: opts(rows.map((r) => r.vendor_id), (v) => ix.party.get(v)?.name ?? v), get: (r) => r.vendor_id },
        ]}
        exportName="vendor-bills"
      />
      <p className="mt-3 text-xs text-muted-foreground">Bills received {fmtDate(rows.map((r) => r.received_at).sort()[0])} – {fmtDate(rows.map((r) => r.received_at).sort().at(-1))} · payments above ৳5,00,000 require step-up MFA.</p>
    </>
  )
}
