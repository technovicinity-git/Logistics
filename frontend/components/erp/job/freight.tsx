"use client"

import { useMemo } from "react"
import { AnchorIcon, CheckIcon, PlaneIcon, ShipIcon, TruckIcon, BoxIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { lineClock, portClock } from "@/lib/demurrage"
import { fmtDateTime, num, relative, hoursUntil, labelize } from "@/lib/format"
import type { Job, TrackingEvent } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Section, KV, Mono, StatusBadge, Money, EmptyState, Callout } from "../ui"
import { ClockCell } from "../clock-cell"
import { BookFreight } from "./book-freight"
import { FreightNextStep, MilestoneForm } from "./freight-steps"
import { confirmBooking } from "@/lib/freight"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function JobFreight({ job }: { job: Job }) {
  const db = useDB()
  const run = useRun()
  const ix = useIndex()
  const booking = db.bookings.find((b) => b.job_id === job.id)
  const containers = db.containers.filter((c) => c.job_id === job.id)
  const events = useMemo(() => db.tracking_events.filter((e) => e.job_id === job.id).sort((a, b) => b.event_time.localeCompare(a.event_time)), [db.tracking_events, job.id])
  const arrival = db.arrival_notices.find((a) => a.job_id === job.id)
  if (!booking && job.stage === "DOCS_VERIFIED") return <BookFreight job={job} />
  if (!booking && !containers.length) return <EmptyState title="No booking yet">Freight is booked after documents are verified (Step 7).</EmptyState>
  const ModeIcon = job.mode === "AIR" ? PlaneIcon : job.mode === "LAND" ? TruckIcon : ShipIcon

  return (
    <div className="space-y-4">
      <FreightNextStep job={job} />
      <div className="grid gap-4 lg:grid-cols-3">
        {booking && (
          <Section title="Booking" description="Step 7 · carrier space and cut-offs" action={
              <div className="flex items-center gap-2">
                <StatusBadge value={booking.status} />
                {booking.status === "REQUESTED" && (
                  <Can cap="freight.booking.manage">
                    <Button size="sm" onClick={() => run((p) => confirmBooking(booking.id, p), "Booking confirmed · job moved to Booked")}><CheckIcon /> Confirm booking</Button>
                  </Can>
                )}
              </div>
            } className="lg:col-span-2">
            <KV
              cols={3}
              items={[
                ["Carrier", ix.party.get(booking.carrier_id ?? "")?.name ?? "—"],
                ["Booking ref", <Mono key="b">{booking.booking_ref ?? "—"}</Mono>],
                [job.mode === "AIR" ? "Flight" : "Vessel / voyage", job.mode === "AIR" ? booking.flight_no : booking.vessel ? `${booking.vessel} ${booking.voyage}` : "—"],
                ["POL", `${placeName(ix, booking.pol)} (${booking.pol})`],
                ["POD", `${placeName(ix, booking.pod)} (${booking.pod})`],
                ["Freight terms", labelize(booking.freight_terms)],
                ["ETD", fmtDateTime(booking.etd)],
                ["ETA", fmtDateTime(booking.eta)],
                ["Consolidation", booking.consolidation ?? "—"],
                [job.mode === "AIR" ? "MAWB" : "MBL", <Mono key="m">{booking.mawb_no ?? booking.mbl_no ?? "—"}</Mono>],
                [job.mode === "AIR" ? "HAWB" : "HBL", <Mono key="h">{booking.hawb_no ?? booking.hbl_no ?? "—"}</Mono>],
                ["Free days (B/L)", booking.free_days ?? "Carrier default"],
              ]}
            />
            {booking.cutoffs && (
              <div className="mt-3 grid grid-cols-3 gap-2 border-t pt-3">
                {(["si", "vgm", "gate_in"] as const).map((k) => {
                  const h = hoursUntil(booking.cutoffs![k])
                  const tone = h == null || h < 0 ? "text-muted-foreground" : h <= 6 ? "text-red-700" : h <= 24 ? "text-amber-700" : ""
                  return (
                    <div key={k} className="rounded-md bg-muted/50 p-2 text-xs">
                      <div className="text-muted-foreground">{k === "si" ? "SI cut-off" : k === "vgm" ? "VGM cut-off" : "Gate-in cut-off"}</div>
                      <div className="font-medium">{fmtDateTime(booking.cutoffs![k])}</div>
                      <div className={cn("tabular", tone)}>{h != null && h < 0 ? "passed" : relative(booking.cutoffs![k])}</div>
                    </div>
                  )
                })}
              </div>
            )}
          </Section>
        )}
        {arrival && (
          <Section title="Arrival & IGM" description="Steps 10–11">
            <KV
              cols={1}
              items={[
                ["Arrival notice", fmtDateTime(arrival.received_at)],
                ["IGM / line", arrival.igm_no ? `${arrival.igm_no} / ${arrival.igm_line}` : "Awaited"],
                ["Packages IGM vs B/L", arrival.igm_packages != null ? `${num(arrival.igm_packages)} vs ${num(arrival.bl_packages)}` : "—"],
                ["Consignee BIN match", arrival.consignee_bin_match == null ? "—" : arrival.consignee_bin_match ? "Yes" : "No"],
                ["Pre-arrival funds", <span key="p" className="inline-flex items-center gap-2"><Money value={arrival.prearrival_fund.total_bdt} /> <StatusBadge value={arrival.prearrival_fund.status} /></span>],
              ]}
            />
            {arrival.igm_amendment_needed && (
              <div className="mt-3">
                <Callout tone="critical" title="IGM amendment needed">IGM and B/L disagree. Ask the carrier to amend before GD lodgement.</Callout>
              </div>
            )}
          </Section>
        )}
      </div>

      {containers.length > 0 && (
        <Section title={`Containers (${containers.length})`} description="ISO 6346 numbers · port demurrage and line detention run as separate clocks" contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Container</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Seal</TableHead>
                <TableHead className="text-right">Gross kg</TableHead>
                <TableHead>Landed</TableHead>
                <TableHead>Gate-out</TableHead>
                <TableHead>Port clock</TableHead>
                <TableHead>Line clock</TableHead>
                <TableHead className="pr-4">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {containers.map((c) => (
                <TableRow key={c.container_no}>
                  <TableCell className="pl-4"><Mono className="font-medium">{c.container_no}</Mono></TableCell>
                  <TableCell>{c.type}</TableCell>
                  <TableCell><Mono className="text-xs">{c.seal_no}</Mono></TableCell>
                  <TableCell className="text-right tabular">{num(c.gross_kg)}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDateTime(c.landed_at)}</TableCell>
                  <TableCell className="text-xs whitespace-nowrap">{fmtDateTime(c.gate_out_at)}</TableCell>
                  <TableCell><ClockCell r={portClock(c, ix.portTariff.get(c.port_code))} showAccrual /></TableCell>
                  <TableCell><ClockCell r={lineClock(c, ix.lineSchedule.get(c.carrier_id ?? ""))} showAccrual /></TableCell>
                  <TableCell className="pr-4"><StatusBadge value={c.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}

      <Section title="Tracking" description="DCSA / IATA events, newest first" action={<ModeIcon className="size-4 text-muted-foreground" aria-hidden />}>
        <div className="space-y-4">
          {booking && job.status === "ACTIVE" && <MilestoneForm job={job} />}
          <TrackingTimeline events={events} />
        </div>
      </Section>
    </div>
  )
}

const EVENT_ICON: Record<TrackingEvent["event_type"], typeof BoxIcon> = { EQUIPMENT: BoxIcon, TRANSPORT: ShipIcon, SHIPMENT: AnchorIcon }

export function TrackingTimeline({ events }: { events: TrackingEvent[] }) {
  const ix = useIndex()
  if (!events.length) return <p className="text-sm text-muted-foreground">No tracking events yet.</p>
  return (
    <ol className="relative space-y-3 border-l pl-5">
      {events.map((e, i) => {
        const Icon = EVENT_ICON[e.event_type]
        return (
          <li key={e.id} className="relative">
            <span className={cn("absolute top-0.5 -left-[29px] flex size-[18px] items-center justify-center rounded-full ring-4 ring-card", i === 0 ? "bg-primary text-white" : "bg-muted text-muted-foreground")}>
              <Icon className="size-2.5" aria-hidden />
            </span>
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className="font-medium">{e.description}</span>
              <span className="text-xs text-muted-foreground">{placeName(ix, e.location)}</span>
              {e.container_no && <Mono className="text-xs text-muted-foreground">{e.container_no}</Mono>}
            </div>
            <div className="text-xs text-muted-foreground">
              {fmtDateTime(e.event_time)} · {e.code} · {e.source}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
