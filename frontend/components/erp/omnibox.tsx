"use client"

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { SearchIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { StatusBadge } from "./ui"

interface Hit {
  key: string
  label: string
  kind: string
  sub: string
  href: string
  stage?: string
}

/** Global omnibox (SRS §6.2): Job No, B/L, AWB, Container No, C-Number, Mushak serial, BIN. */
export function Omnibox() {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const [sel, setSel] = useState(0)
  const router = useRouter()
  const db = useDB()
  const ix = useIndex()
  const scope = useScopedJobIds()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const hits = useMemo<Hit[]>(() => {
    const n = q.trim().toLowerCase()
    if (n.length < 2) return []
    const out: Hit[] = []
    const add = (h: Hit) => out.length < 30 && out.push(h)
    for (const j of db.jobs) {
      if (!scope.has(j.id)) continue
      const cust = ix.party.get(j.customer_id)
      if (j.job_no.toLowerCase().includes(n)) add({ key: j.id, label: j.job_no, kind: "Job", sub: `${cust?.name} · ${j.commodity}`, href: `/jobs/${j.id}`, stage: j.stage })
      else if (j.transport_doc_no?.toLowerCase().includes(n)) add({ key: j.id + "bl", label: j.transport_doc_no!, kind: j.transport_doc_type === "AWB" ? "AWB" : "B/L", sub: j.job_no, href: `/jobs/${j.id}`, stage: j.stage })
      else if (cust?.bin_no.toLowerCase().includes(n)) add({ key: j.id + "bin", label: cust.bin_no, kind: "BIN", sub: `${cust.name} · ${j.job_no}`, href: `/jobs/${j.id}`, stage: j.stage })
    }
    for (const c of db.containers) if (scope.has(c.job_id) && c.container_no.toLowerCase().includes(n)) add({ key: c.container_no, label: c.container_no, kind: "Container", sub: `${c.type} · ${ix.job.get(c.job_id)?.job_no}`, href: `/jobs/${c.job_id}?tab=freight` })
    for (const d of db.declarations) if (scope.has(d.job_id) && d.c_number.toLowerCase().includes(n)) add({ key: d.id, label: d.c_number, kind: "C-Number", sub: `${d.gd_type} · ${ix.job.get(d.job_id)?.job_no}`, href: `/jobs/${d.job_id}?tab=customs` })
    for (const i of db.invoices) if (scope.has(i.job_id) && (i.mushak_serial?.toLowerCase().includes(n) || i.inv_no.toLowerCase().includes(n))) add({ key: i.id, label: i.mushak_serial ?? i.inv_no, kind: "Mushak 6.3", sub: `${i.inv_no} · ${ix.party.get(i.customer_id)?.name}`, href: `/finance/invoices/${i.id}` })
    return out
  }, [q, db, ix, scope])

  const go = (h: Hit) => {
    setOpen(false)
    setQ("")
    router.push(h.href)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-8 w-full max-w-md items-center gap-2 rounded-lg border bg-muted/40 px-2.5 text-sm text-muted-foreground hover:bg-muted"
      >
        <SearchIcon className="size-4" aria-hidden />
        <span className="truncate">Search job, B/L, AWB, container, C-number, Mushak serial, BIN…</span>
        <kbd className="ml-auto hidden rounded border bg-background px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[15%] translate-y-0 gap-0 p-0 sm:max-w-xl" showCloseButton={false}>
          <DialogTitle className="sr-only">Search</DialogTitle>
          <div className="flex items-center gap-2 border-b px-3">
            <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setSel(0)
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") setSel((s) => Math.min(s + 1, hits.length - 1))
                if (e.key === "ArrowUp") setSel((s) => Math.max(s - 1, 0))
                if (e.key === "Enter" && hits[sel]) go(hits[sel])
              }}
              placeholder="e.g. JOB-CTG, BOLU, C-2, CTG/2026-27…"
              className="h-11 flex-1 bg-transparent text-sm outline-none"
              aria-label="Search records"
            />
          </div>
          <ul className="max-h-80 overflow-y-auto p-1" role="listbox">
            {q.trim().length < 2 && <li className="p-4 text-center text-xs text-muted-foreground">Type at least two characters. Results are limited to records in your scope.</li>}
            {q.trim().length >= 2 && hits.length === 0 && <li className="p-4 text-center text-xs text-muted-foreground">No matches in your scope.</li>}
            {hits.map((h, i) => (
              <li key={h.key} role="option" aria-selected={i === sel}>
                <button type="button" onMouseEnter={() => setSel(i)} onClick={() => go(h)} className={`flex w-full items-center gap-3 rounded-md px-2 py-2 text-left ${i === sel ? "bg-muted" : ""}`}>
                  <span className="w-20 shrink-0 text-[11px] font-medium text-muted-foreground uppercase">{h.kind}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-sm">{h.label}</span>
                    <span className="block truncate text-xs text-muted-foreground">{h.sub}</span>
                  </span>
                  {h.stage && <StatusBadge value={h.stage} />}
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  )
}
