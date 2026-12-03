"use client"

import { fileKey, MAX_BYTES, putFile, sha256 } from "@/lib/file-vault"
import Link from "next/link"
import { useRef } from "react"
import { ArrowLeftIcon, UploadIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { uploadDocument } from "@/lib/jobs"
import { fmtDate, fmtDateTime, labelize, MODE_LABEL } from "@/lib/format"
import type { JobDocument } from "@/lib/types"
import { WithParams } from "@/components/erp/params"
import { useSession } from "@/components/erp/session"
import { Section, KV, StatusBadge, Mono, EmptyState } from "@/components/erp/ui"
import { TrackingTimeline } from "@/components/erp/job/freight"
import { usePortalAs, usePortalRun } from "../../portal-as"
import { Button } from "@/components/ui/button"

export function PortalTrack({ params }: { params: Promise<{ id: string }> }) {
  return <WithParams params={params}>{({ id }) => <Track id={id} />}</WithParams>
}

function Track({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const { can } = useSession()
  const { kind: role, partyId } = usePortalAs()
  const job = db.jobs.find((j) => j.id === id)
  // Object-level check (BOLA): a customer sees only their own jobs; an origin agent only CN-origin imports.
  const allowed = !!job && (role === "portal_customer" ? job.customer_id === partyId : role === "portal_agent" ? job.direction === "IMPORT" && job.origin.startsWith("CN") : false)
  if (!job || !allowed) return <EmptyState title="Shipment not found"><Link className="text-primary underline" href="/portal">Back to your shipments</Link></EmptyState>
  const events = db.tracking_events.filter((e) => e.job_id === id).sort((a, b) => b.event_time.localeCompare(a.event_time))
  const docs = db.job_documents.filter((d) => d.job_id === id)
  const canUpload = can("portal.docs.upload") || can("portal.origin_docs.upload")
  return (
    <div className="space-y-4">
      <Link href="/portal" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeftIcon className="size-4" /> All shipments</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold"><Mono>{job.job_no}</Mono></h1>
        <StatusBadge value={job.stage} />
      </div>
      <Section title="Shipment">
        <KV
          cols={3}
          items={[
            ["Route", `${placeName(ix, job.origin)} → ${placeName(ix, job.destination)}`],
            ["Mode", `${MODE_LABEL[job.mode]} · ${labelize(job.direction)}`],
            ["Commodity", job.commodity],
            [job.transport_doc_type === "AWB" ? "AWB" : "B/L", <Mono key="bl">{job.transport_doc_no ?? "—"}</Mono>],
            ["ETD / ETA", `${fmtDate(job.etd)} / ${fmtDate(job.eta)}`],
            ["Packages", `${job.packages} · ${job.gross_weight_kg.toLocaleString("en-IN")} kg`],
          ]}
        />
      </Section>
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
        <Section title="Tracking" description="Carrier events (DCSA / IATA) and updates from our team"><TrackingTimeline events={events} /></Section>
        <Section title="Documents" description="PDF, JPG, PNG or TIFF up to 25 MB">
          <ul className="divide-y text-sm">
            {docs.map((d) => <DocRow key={d.id} d={d} canUpload={canUpload} />)}
          </ul>
        </Section>
      </div>
    </div>
  )
}

function DocRow({ d, canUpload }: { d: JobDocument; canUpload: boolean }) {
  const run = usePortalRun()
  const input = useRef<HTMLInputElement>(null)
  return (
    <li className="flex items-center gap-2 py-2">
      <span className="flex-1">{labelize(d.doc_type)}{d.uploaded_at && <span className="block text-xs text-muted-foreground">{d.file_name} · {fmtDateTime(d.uploaded_at)}</span>}</span>
      {d.status === "MISSING" && canUpload ? (
        <>
          <input ref={input} type="file" className="hidden" accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff" onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ""
            if (!f) return
            const kb = Math.max(1, Math.ceil(f.size / 1024))
            if (!/\.(pdf|jpe?g|png|tiff?)$/i.test(f.name) || f.size > MAX_BYTES) return run((p) => uploadDocument(d.id, f.name, kb, p), "")
            const hash = await sha256(f)
            await putFile(fileKey(d.id, d.version + 1), f)
            await run((p) => uploadDocument(d.id, f.name, kb, p, hash), "Document uploaded")
          }} />
          <Button size="xs" variant="outline" onClick={() => input.current?.click()}><UploadIcon /> Upload</Button>
        </>
      ) : (
        <StatusBadge value={d.status} />
      )}
    </li>
  )
}
