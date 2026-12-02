"use client"

import { useMemo } from "react"
import { DoorOpenIcon } from "lucide-react"
import { useDB, nowISO, mutate } from "@/lib/store"
import { useIndex, useScopedJobIds, placeName } from "@/lib/lookups"
import { releaseCargo } from "@/lib/customs"
import { fmtDateTime, hoursUntil, relative, labelize } from "@/lib/format"
import type { GatePass } from "@/lib/types"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, Stat, Money, Section } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function GatePassesView() {
  return (
    <Guard cap="customs.view" module="M4">
      <GatePasses />
    </Guard>
  )
}

function GatePasses() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const run = useRun()
  const now = new Date(nowISO())
  const rows = useMemo(() => db.gate_passes.filter((g) => ids.has(g.job_id)), [db.gate_passes, ids])
  const paid = db.declarations.filter((d) => ids.has(d.job_id) && d.status === "PAID")
  const dos = db.declarations.filter((d) => ids.has(d.job_id) && !!d.delivery_order)
  const expiring = dos.filter((d) => {
    const h = hoursUntil(d.delivery_order!.valid_until, now) ?? 99
    const out = db.gate_passes.some((g) => g.job_id === d.job_id && g.gate_out_at)
    return !out && h <= 24
  })
  const columns: Column<GatePass>[] = [
    { key: "no", header: "Gate pass", cell: (r) => <Mono className="font-medium">{r.gp_no}</Mono>, value: (r) => r.gp_no },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-xs text-primary">{ix.job.get(r.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.job_id)?.job_no },
    { key: "port", header: "Port", cell: (r) => placeName(ix, r.port_code), value: (r) => r.port_code },
    { key: "ctr", header: "Containers", cell: (r) => <span className="text-xs">{r.container_nos.join(", ") || "Loose cargo"}</span>, value: (r) => r.container_nos.length },
    { key: "iss", header: "Issued", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.issued_at)}</span>, value: (r) => r.issued_at },
    { key: "out", header: "Gate-out", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.gate_out_at)}{r.captured_offline && " · offline"}</span>, value: (r) => r.gate_out_at },
    { key: "bill", header: "Port bill", align: "right", cell: (r) => <Money value={r.port_bill_bdt} />, value: (r) => r.port_bill_bdt },
    { key: "eq", header: "Equipment", cell: (r) => <span className="text-xs">{r.equipment}</span>, value: (r) => r.equipment },
    {
      key: "status",
      header: "Status",
      cell: (r) =>
        r.status === "ISSUED" ? (
          <Can cap="customs.gate_pass.manage" fallback={<StatusBadge value="ISSUED" />}>
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation()
                run((p) => {
                  mutate((d) => {
                    const g = d.gate_passes.find((x) => x.id === r.id)!
                    g.status = "USED"
                    g.gate_out_at = nowISO()
                    for (const c of d.containers.filter((x) => r.container_nos.includes(x.container_no))) {
                      c.gate_out_at = g.gate_out_at
                      c.status = "GATED_OUT"
                    }
                  }, { actor_id: p.user.id, action: "CUSTOMS.GATE_OUT", entity: "customs.gate_passes", entity_ref: r.gp_no })
                  return null
                }, "Gate-out recorded; port clock stopped")
              }}
            >
              Record gate-out
            </Button>
          </Can>
        ) : (
          <StatusBadge value={r.status} label={r.status === "USED" ? "Gated out" : undefined} />
        ),
      value: (r) => r.status,
    },
  ]
  return (
    <>
      <PageHeader
        eyebrow="M4 · Customs"
        steps="Steps 15–16"
        title="Release, DO & gate pass"
        description="After duty is paid: out-of-charge, the carrier’s Delivery Order (with its validity) and the port gate pass. Recording gate-out stops the port storage clock; the line detention clock keeps running until the empty is returned (FR-CUS-007…009)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Paid, awaiting release" value={paid.length} tone={paid.length ? "warning" : "default"} />
        <Stat label="Gate passes open" value={rows.filter((r) => r.status === "ISSUED").length} />
        <Stat label="DO expiring ≤ 24 h" value={expiring.length} tone={expiring.length ? "critical" : "default"} />
        <Stat label="Gated out" value={rows.filter((r) => r.status === "USED").length} tone="good" />
      </div>
      {paid.length > 0 && (
        <Section title="Ready for release" className="mb-4">
          <ul className="divide-y text-sm">
            {paid.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
                <Mono className="font-medium">{ix.job.get(d.job_id)?.job_no}</Mono>
                <Mono className="text-xs text-muted-foreground">{d.c_number}</Mono>
                <span className="text-xs text-muted-foreground">{ix.party.get(ix.job.get(d.job_id)?.customer_id ?? "")?.name}</span>
                <Can cap="customs.gate_pass.manage">
                  <Button size="sm" className="ml-auto" onClick={() => run((p) => releaseCargo(d.id, p), "Out of charge · DO and gate pass issued")}>
                    <DoorOpenIcon /> OOC, DO & gate pass
                  </Button>
                </Can>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {dos.length > 0 && (
        <Section title="Delivery orders" className="mb-4">
          <ul className="divide-y text-sm">
            {dos.map((d) => {
              const h = hoursUntil(d.delivery_order!.valid_until, now) ?? 0
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
                  <Mono className="font-medium">{d.delivery_order!.do_no}</Mono>
                  <span className="text-xs">{ix.job.get(d.job_id)?.job_no}</span>
                  <span className="text-xs text-muted-foreground">issued {fmtDateTime(d.delivery_order!.issued_at)}</span>
                  <span className="ml-auto flex items-center gap-2">
                    <Money value={d.delivery_order!.charges_bdt} />
                    <StatusBadge value={h <= 0 ? "EXPIRED" : h <= 24 ? "T24" : "VALID"} label={h <= 0 ? "Expired" : `Valid · ${relative(d.delivery_order!.valid_until, now)}`} />
                  </span>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowHref={(r) => `/jobs/${r.job_id}?tab=customs`}
        search={(r) => `${r.gp_no} ${ix.job.get(r.job_id)?.job_no} ${r.container_nos.join(" ")}`}
        filters={[{ key: "status", label: "Status", options: opts(rows.map((r) => r.status), labelize), get: (r) => r.status }]}
        exportName="gate-passes"
      />
    </>
  )
}
