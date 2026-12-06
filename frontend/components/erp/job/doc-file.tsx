"use client"

/* Document checklist file cell: shadcn Attachment card, real file upload (hashed and kept in the
 * browser vault) and a viewer for PDFs and images. */
import { useEffect, useRef, useState } from "react"
import { DownloadIcon, EyeIcon, FileImageIcon, FileTextIcon, FileWarningIcon, PaperclipIcon } from "lucide-react"
import { useIndex } from "@/lib/lookups"
import { DOC_LABEL, uploadDocument } from "@/lib/jobs"
import { ACCEPTED, fileKey, getFile, MAX_BYTES, putFile, sha256, type StoredFile } from "@/lib/file-vault"
import { fmtDateTime, num } from "@/lib/format"
import type { DocVersion, Job, JobDocument } from "@/lib/types"
import { useRun } from "../actions"
import { Can } from "../session"
import { Mono, StatusBadge } from "../ui"
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle, AttachmentTrigger } from "@/components/ui/attachment"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "@/components/ui/carousel"

const isImage = (name: string | null) => !!name && /\.(jpe?g|png|tiff?)$/i.test(name)

/** The file column: an Attachment card that opens the viewer. */
export function DocFileCell({ doc, job, uploading }: { doc: JobDocument; job: Job; uploading: boolean }) {
  const [open, setOpen] = useState(false)
  if (uploading)
    return (
      <Attachment size="xs" state="uploading" className="w-60">
        <AttachmentMedia><Spinner /></AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle>Uploading…</AttachmentTitle>
          <AttachmentDescription>Hashing and scanning</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
    )
  if (!doc.file_name)
    return (
      <Attachment size="xs" state="idle" className="w-60">
        <AttachmentMedia><FileWarningIcon /></AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle className="font-normal text-muted-foreground">No file yet</AttachmentTitle>
          <AttachmentDescription>PDF, JPG, PNG or TIFF · max 25 MB</AttachmentDescription>
        </AttachmentContent>
      </Attachment>
    )
  const Icon = isImage(doc.file_name) ? FileImageIcon : FileTextIcon
  return (
    <>
      <Attachment size="xs" state={doc.scan_status === "INFECTED" ? "error" : "done"} className="w-60">
        <AttachmentTrigger aria-label={`View ${doc.file_name}`} onClick={() => setOpen(true)} />
        <AttachmentMedia><Icon /></AttachmentMedia>
        <AttachmentContent>
          <AttachmentTitle title={doc.file_name}>{doc.file_name}</AttachmentTitle>
          <AttachmentDescription>v{doc.version} · {num(doc.size_kb ?? 0)} KB</AttachmentDescription>
        </AttachmentContent>
        <AttachmentActions>
          <AttachmentAction aria-label="View file" onClick={() => setOpen(true)}><EyeIcon /></AttachmentAction>
        </AttachmentActions>
      </Attachment>
      <DocViewer doc={doc} job={job} open={open} onOpenChange={setOpen} />
    </>
  )
}

/** "Upload" / "New version": picks a real file, hashes it, stores it, then records the new version. */
export function DocUploadButton({ doc, onUploading }: { doc: JobDocument; onUploading: (busy: boolean) => void }) {
  const run = useRun()
  const input = useRef<HTMLInputElement>(null)
  const pick = async (f: File) => {
    const kb = Math.max(1, Math.ceil(f.size / 1024))
    const label = DOC_LABEL[doc.doc_type] ?? doc.doc_type
    // Type/size problems come back from the domain action as a toast; nothing is stored.
    if (!/\.(pdf|jpe?g|png|tiff?)$/i.test(f.name) || f.size > MAX_BYTES) return run((p) => uploadDocument(doc.id, f.name, kb, p), "")
    onUploading(true)
    try {
      const hash = await sha256(f)
      await putFile(fileKey(doc.id, doc.version + 1), f)
      await run((p) => uploadDocument(doc.id, f.name, kb, p, hash), `${label} uploaded, scanned clean`)
    } finally {
      onUploading(false)
    }
  }
  return (
    <Can cap="jobs.document.upload">
      <input
        ref={input}
        type="file"
        accept={ACCEPTED}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ""
          if (f) void pick(f)
        }}
      />
      <Button size="sm" variant={doc.status === "MISSING" ? "default" : "outline"} onClick={() => input.current?.click()}>
        <PaperclipIcon /> {doc.status === "MISSING" ? "Attach file" : "Attach new version"}
      </Button>
    </Can>
  )
}

/** Viewer: the stored file (PDF in a frame, images inline) or, for seeded demo files, a preview built from the job. */
function DocViewer({ doc, job, open, onOpenChange }: { doc: JobDocument; job: Job; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col sm:max-w-4xl">{open && <ViewerBody doc={doc} job={job} />}</DialogContent>
    </Dialog>
  )
}

type Ver = Omit<DocVersion, "file_name"> & { file_name: string | null; current: boolean }

/** Every version of the document, newest first. Early versions from before history was kept have no details. */
function versionsOf(doc: JobDocument): Ver[] {
  const out: Ver[] = []
  for (let n = doc.version; n >= 1; n--) {
    if (n === doc.version) out.push({ version: n, file_name: doc.file_name, size_kb: doc.size_kb, sha256: doc.sha256, scan_status: doc.scan_status, uploaded_by: doc.uploaded_by, uploaded_at: doc.uploaded_at, current: true })
    else {
      const h = doc.history?.find((x) => x.version === n)
      out.push(h ? { ...h, current: false } : { version: n, file_name: null, size_kb: null, sha256: null, scan_status: null, uploaded_by: null, uploaded_at: null, current: false })
    }
  }
  return out
}

function ViewerBody({ doc, job }: { doc: JobDocument; job: Job }) {
  const ix = useIndex()
  const vers = versionsOf(doc)
  const [api, setApi] = useState<CarouselApi>()
  const [idx, setIdx] = useState(0)
  useEffect(() => {
    if (!api) return
    const on = () => setIdx(api.selectedScrollSnap())
    api.on("select", on)
    return () => {
      api.off("select", on)
    }
  }, [api])
  const v = vers[idx] ?? vers[0]
  const label = DOC_LABEL[doc.doc_type] ?? doc.doc_type

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2">
          {label} {v.current ? <StatusBadge value={doc.status} /> : <StatusBadge value="SUPERSEDED" tone="gray" label="Superseded" />} {v.scan_status && <StatusBadge value={v.scan_status} />}
        </DialogTitle>
        <DialogDescription>
          <span className="font-medium text-foreground">Version {v.version} of {doc.version}</span>
          {v.current ? " · current" : " · earlier version"}
          {v.file_name ? (
            <>
              {" · "}
              <Mono>{v.file_name}</Mono> · {num(v.size_kb ?? 0)} KB · uploaded {fmtDateTime(v.uploaded_at)} by {ix.user.get(v.uploaded_by ?? "")?.name ?? "Portal"}
              <span className="block">SHA-256 <Mono className="text-[11px] break-all">{v.sha256}</Mono></span>
            </>
          ) : (
            " · no details were recorded for this early version"
          )}
        </DialogDescription>
      </DialogHeader>

      {vers.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Versions">
          {vers.map((x, i) => (
            <Button key={x.version} type="button" size="xs" variant={i === idx ? "default" : "outline"} onClick={() => api?.scrollTo(i)} aria-current={i === idx}>
              v{x.version}{x.current ? " · current" : ""}
            </Button>
          ))}
          <span className="ml-auto text-xs text-muted-foreground">Use ‹ › or the arrow keys to browse versions</span>
        </div>
      )}

      <Carousel setApi={setApi} className="min-h-0 flex-1" tabIndex={0}>
        <CarouselContent>
          {vers.map((x) => (
            <CarouselItem key={x.version}>
              <VersionSlide doc={doc} job={job} ver={x} label={label} />
            </CarouselItem>
          ))}
        </CarouselContent>
        {vers.length > 1 && (
          <>
            <CarouselPrevious className="left-2 z-10 bg-background/90" />
            <CarouselNext className="right-2 z-10 bg-background/90" />
          </>
        )}
      </Carousel>
    </>
  )
}

/** One version: the stored file (PDF/image), or the generated preview when its bytes aren't in this browser. */
function VersionSlide({ doc, job, ver, label }: { doc: JobDocument; job: Job; ver: Ver; label: string }) {
  const [file, setFile] = useState<StoredFile | null | undefined>(undefined)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    let made: string | null = null
    void getFile(fileKey(doc.id, ver.version)).then((f) => {
      if (!live) return
      setFile(f ?? null)
      if (f) {
        made = URL.createObjectURL(f.blob)
        setUrl(made)
      }
    })
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [doc.id, ver.version])
  const type = file?.type ?? ""
  return (
    <div className="space-y-2">
      <div className="h-[58vh] overflow-auto rounded-lg border bg-muted/30">
        {file === undefined ? (
          <div className="flex h-full items-center justify-center"><Spinner /></div>
        ) : file && url && type === "application/pdf" ? (
          <iframe src={url} title={`${label} v${ver.version}`} className="h-full w-full rounded-lg bg-white" />
        ) : file && url && /^image\/(png|jpe?g|gif|webp)$/.test(type) ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object URL, not an optimisable asset
          <img src={url} alt={`${label} v${ver.version}`} className="mx-auto max-h-full object-contain" />
        ) : file ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <FileImageIcon className="size-8" />
            This file type ({type || "unknown"}) can’t be previewed in the browser. Download it to open.
          </div>
        ) : (
          <DemoPreview doc={{ ...doc, version: ver.version }} job={job} label={label} />
        )}
      </div>
      <div className="flex justify-end">
        {file && url && (
          <Button size="sm" nativeButton={false} render={<a href={url} download={file.name} />}>
            <DownloadIcon /> Download v{ver.version}
          </Button>
        )}
      </div>
    </div>
  )
}

/** Seeded documents have no bytes in this demo: show what the document says, from the job record. */
function DemoPreview({ doc, job, label }: { doc: JobDocument; job: Job; label: string }) {
  const ix = useIndex()
  const cust = ix.party.get(job.customer_id)
  const rows: [string, string][] = [
    ["Job", job.job_no],
    ["Consignee", cust ? `${cust.name}, ${cust.address}` : "—"],
    ["BIN / TIN", cust ? `${cust.bin_no ?? "—"} / ${cust.tin_no ?? "—"}` : "—"],
    ["Commodity", job.commodity],
    ["HS code", job.hs_code],
    ["Packages", num(job.packages)],
    ["Gross weight", `${num(job.gross_weight_kg)} kg`],
    ["Value", `USD ${num(job.cargo_value_usd)} (${job.incoterm})`],
    ["Route", `${job.origin} → ${job.destination}`],
    ["Transport document", job.transport_doc_no ?? "—"],
  ]
  return (
    <div className="p-4">
      <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        Demo data: the original file isn’t stored in this demo, so this preview is built from the job record. Upload a new version to view the real file.
      </p>
      <article className="mx-auto max-w-2xl rounded-md border bg-white p-8 text-neutral-900 shadow-sm">
        <header className="mb-6 flex items-start justify-between border-b pb-4">
          <div>
            <h2 className="text-lg font-semibold uppercase tracking-wide">{label}</h2>
            <p className="text-xs text-neutral-500">ASYCUDA code {doc.asycuda_code} · version {doc.version}</p>
          </div>
          <Mono className="text-xs text-neutral-500">{doc.asycuda_code}-{job.job_no.slice(-5)}</Mono>
        </header>
        <dl className="grid grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-neutral-500">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </article>
    </div>
  )
}
