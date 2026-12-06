"use client"

import { DoorOpenIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { recordGateOut } from "@/lib/customs"
import { clientId, enqueue, isOffline, useOffline } from "@/lib/offline"
import { fmtDateTime } from "@/lib/format"
import { useSession } from "@/components/erp/session"
import { EmptyState, Mono, PageHeader } from "@/components/erp/ui"
import { OfflineToggle, SyncBanner } from "@/components/erp/offline-controls"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"

export function PortGate() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { can } = useSession()
  const { queue } = useOffline()
  if (!can("field.port_gate") && !can("customs.gate_pass.manage")) return <EmptyState title="Not available">Port gate capture is for port liaison officers.</EmptyState>
  const queued = new Set(queue.flatMap((a) => (a.kind === "gate" ? [a.gpId] : [])))
  const issued = db.gate_passes.filter((g) => g.status === "ISSUED")
  const recent = db.gate_passes.filter((g) => g.gate_out_at).sort((a, b) => b.gate_out_at!.localeCompare(a.gate_out_at!)).slice(0, 5)
  const gateOut = (id: string, no: string) => {
    if (isOffline()) {
      enqueue({ clientId: clientId(), at: new Date().toISOString(), kind: "gate", label: `Gate-out ${no}`, gpId: id })
      toast.add({ title: "Gate-out saved on device", description: "Port clock stops at sync time with the captured timestamp flagged offline.", type: "success" })
      return
    }
    run((p) => recordGateOut(id, p, { clientId: clientId() }), "Gate-out recorded · port clock stopped")
  }
  return (
    <div>
      <PageHeader eyebrow="Field operations" title="Port gate-out" description="Record when a released container leaves the port gate. This stops the port demurrage clock." actions={<OfflineToggle />} />
      <SyncBanner />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {issued.length === 0 && <EmptyState title="No gate passes waiting">Released containers appear here once the gate pass is issued.</EmptyState>}
      {issued.map((g) => (
        <article key={g.id} className="rounded-xl border bg-card p-4">
          <div className="flex items-center gap-2"><Mono className="font-semibold">{g.gp_no}</Mono><span className="ml-auto text-xs text-muted-foreground">{placeName(ix, g.port_code)}</span></div>
          <div className="mt-1 text-sm">{ix.job.get(g.job_id)?.job_no}</div>
          <div className="text-xs text-muted-foreground">{g.container_nos.join(", ")} · {g.equipment} · issued {fmtDateTime(g.issued_at)}</div>
          <Button className="mt-3 w-full" disabled={queued.has(g.id)} onClick={() => gateOut(g.id, g.gp_no)}><DoorOpenIcon /> {queued.has(g.id) ? "Queued for sync" : "Record gate-out"}</Button>
        </article>
      ))}
      </div>
      {recent.length > 0 && (
        <div className="mt-6">
        <section>
          <h2 className="mb-2 text-sm font-semibold text-muted-foreground">Recent gate-outs</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {recent.map((g) => <li key={g.id} className="flex items-center gap-2 px-3 py-2"><Mono>{g.gp_no}</Mono><span className="ml-auto text-xs">{fmtDateTime(g.gate_out_at)}{g.captured_offline ? " · offline" : ""}</span></li>)}
          </ul>
        </section>
        </div>
      )}
    </div>
  )
}
