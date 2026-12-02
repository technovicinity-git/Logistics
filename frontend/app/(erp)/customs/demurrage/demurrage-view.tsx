"use client"

import { useMemo } from "react"
import { useDB, nowISO } from "@/lib/store"
import { useIndex, useScopedJobIds, placeName } from "@/lib/lookups"
import { lineClock, portClock, ALERT_RANK, worst } from "@/lib/demurrage"
import { fmtDateTime, usd } from "@/lib/format"
import type { Container } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, Mono, Stat, Section, Callout, StatusBadge } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { ClockCell } from "@/components/erp/clock-cell"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function DemurrageView() {
  return (
    <Guard cap="customs.demurrage.view" module="M4">
      <Demurrage />
    </Guard>
  )
}

function Demurrage() {
  const db = useDB()
  const ix = useIndex()
  const ids = useScopedJobIds()
  const now = new Date(nowISO())
  const rows = useMemo(
    () =>
      db.containers
        .filter((c) => ids.has(c.job_id) && c.landed_at)
        .map((c) => {
          const port = portClock(c, ix.portTariff.get(c.port_code), now)
          const line = lineClock(c, ix.lineSchedule.get(c.carrier_id ?? ""), now)
          return { c, port, line, worst: worst(port.alert, line.alert) }
        })
        .sort((a, b) => ALERT_RANK[b.worst] - ALERT_RANK[a.worst] || (a.port.hours_to_expiry ?? 9e9) - (b.port.hours_to_expiry ?? 9e9)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.containers, ids, ix],
  )
  type Row = (typeof rows)[number]
  const charging = rows.filter((r) => r.port.state === "CHARGING" || r.line.state === "CHARGING")
  const accrued = rows.reduce((s, r) => s + r.port.accrued_usd + r.line.accrued_usd, 0)
  const exposure = charging.reduce((s, r) => s + (r.port.state === "CHARGING" ? r.port.next_day_usd : 0) + (r.line.state === "CHARGING" ? r.line.next_day_usd : 0), 0)
  const waivers = db.port_tariffs.flatMap((t) => t.waivers.filter((w) => w.from <= now.toISOString().slice(0, 10) && now.toISOString().slice(0, 10) <= w.to).map((w) => ({ ...w, port: t.port_code })))

  const columns: Column<Row>[] = [
    { key: "no", header: "Container", cell: (r) => <Mono className="font-medium">{r.c.container_no}</Mono>, value: (r) => r.c.container_no },
    { key: "type", header: "Type", cell: (r) => r.c.type, value: (r) => r.c.type },
    { key: "job", header: "Job", cell: (r) => <Mono className="text-xs text-primary">{ix.job.get(r.c.job_id)?.job_no}</Mono>, value: (r) => ix.job.get(r.c.job_id)?.job_no },
    { key: "port", header: "Port", cell: (r) => placeName(ix, r.c.port_code), value: (r) => r.c.port_code },
    { key: "line", header: "Line", cell: (r) => <span className="text-xs">{ix.party.get(r.c.carrier_id ?? "")?.name}</span>, value: (r) => ix.party.get(r.c.carrier_id ?? "")?.name },
    { key: "landed", header: "Landed", cell: (r) => <span className="text-xs whitespace-nowrap">{fmtDateTime(r.c.landed_at)}</span>, value: (r) => r.c.landed_at },
    { key: "pc", header: "Port storage (demurrage)", cell: (r) => <ClockCell r={r.port} showAccrual />, value: (r) => r.port.hours_to_expiry ?? -r.port.chargeable_days },
    { key: "lc", header: "Line detention", cell: (r) => <ClockCell r={r.line} showAccrual />, value: (r) => r.line.hours_to_expiry ?? -r.line.chargeable_days },
    { key: "acc", header: "Accrued", align: "right", cell: (r) => <span className="tabular">{usd(r.port.accrued_usd + r.line.accrued_usd)}</span>, value: (r) => r.port.accrued_usd + r.line.accrued_usd },
  ]

  return (
    <>
      <PageHeader
        eyebrow="M4 · Customs"
        steps="Steps 15–16, 22"
        title="Demurrage & detention"
        description="Two independent clocks per container. Port storage rent runs from common landing until gate-out under the port authority’s slab tariff; line detention runs from discharge until the empty is returned (EIR), on the carrier’s schedule or the free days negotiated on the B/L. Alerts fire at T-48 h, T-24 h and expiry (FR-CUS-011)."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Containers tracked" value={rows.length} />
        <Stat label="Expiring ≤ 48 h" value={rows.filter((r) => r.worst === "T48" || r.worst === "T24").length} tone="warning" />
        <Stat label="Charging now" value={charging.length} tone={charging.length ? "critical" : "default"} />
        <Stat label="Accrued / next 24 h" value={usd(accrued, 0)} hint={`+${usd(exposure, 0)} tomorrow if nothing moves`} tone={accrued ? "critical" : "default"} />
      </div>
      {waivers.map((w) => (
        <div key={w.port + w.ref} className="mb-4">
          <Callout tone="info" title={`${placeName(ix, w.port)}: ${w.effect}`}>
            {w.ref}, {w.from} to {w.to}. The engine applies it automatically to days inside the window.
          </Callout>
        </div>
      ))}
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.c.container_no}
        rowHref={(r) => `/jobs/${r.c.job_id}?tab=freight`}
        search={(r) => `${r.c.container_no} ${ix.job.get(r.c.job_id)?.job_no}`}
        filters={[
          { key: "alert", label: "Alert", options: [{ value: "EXPIRED", label: "Expired / charging" }, { value: "T24", label: "≤ 24 h" }, { value: "T48", label: "≤ 48 h" }, { value: "NONE", label: "In free time / stopped" }], get: (r) => r.worst },
          { key: "port", label: "Port", options: opts(rows.map((r) => r.c.port_code), (v) => placeName(ix, v)), get: (r) => r.c.port_code },
        ]}
        exportName="demurrage-detention"
      />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Port storage tariffs" description="Effective-dated · USD per TEU/FEU per day" contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Port</TableHead>
                <TableHead>Free</TableHead>
                <TableHead>Slabs (20′ / 40′)</TableHead>
                <TableHead className="pr-4">Penal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {db.port_tariffs.map((t) => (
                <TableRow key={t.port_code}>
                  <TableCell className="pl-4">{placeName(ix, t.port_code)}</TableCell>
                  <TableCell>{t.free_hours ? `${t.free_hours} h` : `${t.free_days} d`}</TableCell>
                  <TableCell className="text-xs whitespace-normal">{t.slabs.map((s) => `d${s.from_day}${s.to_day ? `–${s.to_day}` : "+"}: ${s.usd_per_kg != null ? `$${s.usd_per_kg}/kg` : `$${s.usd_20}/$${s.usd_40}`}`).join(" · ")}</TableCell>
                  <TableCell className="pr-4 text-xs">{t.penal_after_day ? `${t.penal_multiplier}× after day ${t.penal_after_day}` : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        <Section title="Line detention schedules" description="Carrier defaults; B/L-negotiated free days override" contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Carrier</TableHead>
                <TableHead>Free (dry / reefer)</TableHead>
                <TableHead className="pr-4">Slabs (20′ / 40′)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {db.line_detention.map((l) => (
                <TableRow key={l.carrier_id}>
                  <TableCell className="pl-4">{l.carrier}</TableCell>
                  <TableCell>{l.dry_free_days} / {l.reefer_free_days} d</TableCell>
                  <TableCell className="pr-4 text-xs whitespace-normal">{l.slabs.map((s) => `d${s.from_day}${s.to_day ? `–${s.to_day}` : "+"}: $${s.usd_20}/$${s.usd_40}`).join(" · ")} · reefer ×{l.reefer_multiplier}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        <StatusBadge value="CHARGING" label="Charging" /> amounts are accruals at today’s slab; the carrier/port invoice settles the final figure.
      </p>
    </>
  )
}
