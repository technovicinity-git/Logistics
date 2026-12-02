"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDateTime } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Section, Mono } from "../ui"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

/** Append-only events that touch this job or any record hanging off it (DATA-006). */
export function JobAudit({ job }: { job: Job }) {
  const db = useDB()
  const ix = useIndex()
  const events = useMemo(() => {
    const refs = new Set<string>([job.job_no])
    db.declarations.filter((d) => d.job_id === job.id).forEach((d) => refs.add(d.c_number))
    db.duty_payments.filter((d) => d.job_id === job.id).forEach((d) => refs.add(d.dp_no))
    db.invoices.filter((d) => d.job_id === job.id).forEach((d) => refs.add(d.inv_no))
    db.vendor_bills.filter((d) => d.job_id === job.id).forEach((d) => refs.add(d.bill_no))
    db.trips.filter((t) => t.job_ids.includes(job.id)).forEach((t) => refs.add(t.trip_no))
    db.bsw_permits.filter((d) => d.job_id === job.id).forEach((d) => refs.add(d.bsw_app_id))
    const q = db.quotations.find((x) => x.id === job.quotation_id)
    if (q) refs.add(q.qt_no)
    return db.audit_events.filter((e) => [...refs].some((r) => e.entity_ref === r || e.entity_ref.startsWith(r + "/")))
  }, [db, job])
  return (
    <Section title="Audit trail" description="Immutable, hash-chained in production · newest first" contentClassName="px-0">
      {events.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">When</TableHead>
              <TableHead>Actor</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Record</TableHead>
              <TableHead>Rule</TableHead>
              <TableHead className="pr-4">Correlation</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="pl-4 text-xs whitespace-nowrap">{fmtDateTime(e.at)}</TableCell>
                <TableCell className="text-sm">{ix.user.get(e.actor_id)?.name ?? "System"}</TableCell>
                <TableCell><Mono className="text-xs">{e.action}</Mono></TableCell>
                <TableCell><Mono className="text-xs text-muted-foreground">{e.entity_ref}</Mono></TableCell>
                <TableCell className="text-xs">{e.reason_code ?? "—"}</TableCell>
                <TableCell className="pr-4"><Mono className="text-[11px] text-muted-foreground">{e.correlation_id}</Mono></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="px-4 text-sm text-muted-foreground">No events recorded for this job yet.</p>
      )}
    </Section>
  )
}
