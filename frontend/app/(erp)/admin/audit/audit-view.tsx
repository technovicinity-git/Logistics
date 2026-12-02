"use client"

import { useMemo, useState } from "react"
import { LockIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { fmtDateTime, labelize } from "@/lib/format"
import type { AuditEvent, SecurityEvent } from "@/lib/types"
import { Guard } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Stat } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"

export function AuditView() {
  return (
    <Guard cap="audit.view">
      <Audit />
    </Guard>
  )
}

const json = (v: unknown) => (v == null ? "—" : JSON.stringify(v))

function Audit() {
  const db = useDB()
  const ix = useIndex()
  const [open, setOpen] = useState<string | null>(null)
  const events = db.audit_events
  const sec = db.security_events
  const modules = useMemo(() => opts(events.map((e) => e.entity.split(".")[0]), labelize), [events])
  const columns: Column<AuditEvent>[] = [
    { key: "at", header: "When (BST)", cell: (r) => <span className="text-xs tabular">{fmtDateTime(r.at)}</span>, value: (r) => r.at },
    { key: "actor", header: "Actor", cell: (r) => <><span className="text-sm">{ix.user.get(r.actor_id)?.name ?? "system"}</span>{r.delegator_id && <span className="block text-[11px] text-muted-foreground">on behalf of {ix.user.get(r.delegator_id)?.name}</span>}</>, value: (r) => ix.user.get(r.actor_id)?.name },
    { key: "action", header: "Action", cell: (r) => <Mono className="text-xs">{r.action}</Mono>, value: (r) => r.action },
    { key: "ent", header: "Record", cell: (r) => <><Mono className="text-xs">{r.entity_ref}</Mono><span className="block text-[11px] text-muted-foreground">{r.entity}</span></>, value: (r) => r.entity_ref },
    { key: "reason", header: "Reason", cell: (r) => (r.reason_code ? <StatusBadge value={r.reason_code} tone="violet" label={r.reason_code} /> : <span className="text-muted-foreground">—</span>), value: (r) => r.reason_code },
    {
      key: "diff",
      header: "Change",
      cell: (r) =>
        r.before || r.after ? (
          <button type="button" className="text-left text-xs text-primary hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(open === r.id ? null : r.id) }}>
            {open === r.id ? <span className="block max-w-80 font-mono break-all text-foreground"><span className="text-red-700">− {json(r.before)}</span><br /><span className="text-emerald-700">+ {json(r.after)}</span></span> : "Show diff"}
          </button>
        ) : <span className="text-muted-foreground">—</span>,
      value: (r) => `${json(r.before)} → ${json(r.after)}`,
    },
    { key: "ip", header: "IP · correlation", cell: (r) => <span className="text-[11px] text-muted-foreground">{r.ip_address}<Mono className="block">{r.correlation_id.slice(0, 18)}</Mono></span>, value: (r) => r.correlation_id },
  ]
  const secCols: Column<SecurityEvent>[] = [
    { key: "at", header: "When (BST)", cell: (r) => <span className="text-xs tabular">{fmtDateTime(r.at)}</span>, value: (r) => r.at },
    { key: "type", header: "Event", cell: (r) => <StatusBadge value={r.type} tone={/DENIED|FAIL|LOCK/.test(r.type) ? "red" : "gray"} />, value: (r) => r.type },
    { key: "user", header: "User", cell: (r) => ix.user.get(r.user_id ?? "")?.name ?? "unknown", value: (r) => ix.user.get(r.user_id ?? "")?.name },
    { key: "detail", header: "Detail", cell: (r) => <span className="text-xs">{r.detail}</span>, value: (r) => r.detail },
    { key: "ip", header: "IP", cell: (r) => <Mono className="text-xs">{r.ip_address}</Mono>, value: (r) => r.ip_address },
  ]
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Audit & security log"
        description="Append-only record of every state change (who, what, before → after, reason code and correlation id) and of security events such as denied authorizations, MFA challenges and lockouts. Entries can’t be edited or deleted; exports are themselves audited."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Audit events" value={events.length} icon={<LockIcon />} hint="Immutable · WORM retained" />
        <Stat label="Actors" value={new Set(events.map((e) => e.actor_id)).size} />
        <Stat label="SoD-tagged actions" value={events.filter((e) => e.reason_code?.includes("SOD")).length} />
        <Stat label="Security events" value={sec.length} tone={sec.some((s) => s.type.includes("DENIED")) ? "warning" : "default"} />
      </div>
      <DataTable
        rows={events}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.action} ${r.entity_ref} ${ix.user.get(r.actor_id)?.name}`}
        filters={[
          { key: "m", label: "Module", options: modules, get: (r) => r.entity.split(".")[0] },
          { key: "a", label: "Actor", options: opts(events.map((e) => e.actor_id), (v) => ix.user.get(v)?.name ?? v), get: (r) => r.actor_id },
        ]}
        exportName="audit-log"
      />
      <Section title="Security events" className="mt-6" contentClassName="px-0">
        <div className="px-4">
          <DataTable rows={sec} columns={secCols} rowKey={(r) => r.id} search={(r) => `${r.type} ${r.detail}`} exportName="security-events" />
        </div>
      </Section>
    </>
  )
}
