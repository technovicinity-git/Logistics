"use client"

import { useMemo, useState, type ReactNode } from "react"
import { usePageAllows } from "./session"
import { useRouter } from "next/navigation"
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, DownloadIcon, SearchIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"

export interface Column<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  /** Value used for sorting and CSV export. Omit to make the column unsortable. */
  value?: (row: T) => string | number | null | undefined
  align?: "left" | "right" | "center"
  className?: string
  /** Leave out of CSV (e.g. masked or action columns). */
  noExport?: boolean
}

export interface Filter<T> {
  key: string
  label: string
  options: { value: string; label: string }[]
  get: (row: T) => string | null | undefined
}

export function DataTable<T>({
  rows,
  columns,
  search,
  filters = [],
  rowHref,
  rowKey,
  pageSize = 20,
  toolbar,
  exportName,
  empty = "No records match.",
  dense,
}: {
  rows: T[]
  columns: Column<T>[]
  search?: (row: T) => string
  filters?: Filter<T>[]
  rowHref?: (row: T) => string
  rowKey: (row: T) => string
  pageSize?: number
  toolbar?: ReactNode
  exportName?: string
  empty?: ReactNode
  dense?: boolean
}) {
  const router = useRouter()
  const canExport = usePageAllows("export")
  const [q, setQ] = useState("")
  const [f, setF] = useState<Record<string, string>>({})
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [page, setPage] = useState(0)

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    let out = rows.filter((r) => (!needle || !search ? true : search(r).toLowerCase().includes(needle)))
    for (const flt of filters) {
      const v = f[flt.key]
      if (v) out = out.filter((r) => flt.get(r) === v)
    }
    if (sort) {
      const col = columns.find((c) => c.key === sort.key)
      if (col?.value) {
        const get = col.value
        out = [...out].sort((a, b) => {
          const x = get(a), y = get(b)
          if (x == null) return 1
          if (y == null) return -1
          return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
        })
      }
    }
    return out
  }, [rows, q, f, sort, filters, columns, search])

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const cur = Math.min(page, pages - 1)
  const visible = filtered.slice(cur * pageSize, cur * pageSize + pageSize)

  function exportCsv() {
    const cols = columns.filter((c) => c.value && !c.noExport)
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`
    const csv = [cols.map((c) => esc(typeof c.header === "string" ? c.header : c.key)).join(","), ...filtered.map((r) => cols.map((c) => esc(c.value!(r))).join(","))].join("\n")
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `${exportName ?? "export"}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-3">
      {(search || filters.length > 0 || toolbar || exportName) && (
        <div className="flex flex-wrap items-center gap-2">
          {search && (
            <div className="relative w-full max-w-xs">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(0) }} placeholder="Search…" className="pl-8" aria-label="Search table" />
            </div>
          )}
          {filters.map((flt) => (
            <NativeSelect key={flt.key} size="default" value={f[flt.key] ?? ""} onChange={(e) => { setF({ ...f, [flt.key]: e.target.value }); setPage(0) }} aria-label={flt.label}>
              <NativeSelectOption value="">{flt.label}: all</NativeSelectOption>
              {flt.options.map((o) => (
                <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>
              ))}
            </NativeSelect>
          ))}
          <div className="ml-auto flex items-center gap-2">
            {toolbar}
            {exportName && canExport && (
              <Button variant="outline" size="sm" onClick={exportCsv}>
                <DownloadIcon data-icon="inline-start" /> CSV
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
        <Table data-sort="off">
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              {columns.map((c) => (
                <TableHead key={c.key} aria-sort={c.value ? (sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none") : undefined} className={cn("h-9 text-xs font-medium text-muted-foreground", c.align === "right" && "text-right", c.align === "center" && "text-center", c.className)}>
                  {c.value ? (
                    <button
                      type="button"
                      className={cn("inline-flex items-center gap-1 hover:text-foreground", c.align === "right" && "flex-row-reverse")}
                      onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}
                      aria-label={`Sort by ${typeof c.header === "string" ? c.header : c.key}`}
                    >
                      {c.header}
                      {sort?.key === c.key ? (sort.dir === 1 ? <ArrowUpIcon className="size-3" /> : <ArrowDownIcon className="size-3" />) : <ArrowUpDownIcon className="size-3 opacity-40" />}
                    </button>
                  ) : (
                    c.header
                  )}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns.length} className="py-10 text-center text-sm text-muted-foreground">
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              visible.map((r) => (
                <TableRow
                  key={rowKey(r)}
                  className={cn(rowHref && "cursor-pointer")}
                  onClick={rowHref ? (e) => {
                    if ((e.target as HTMLElement).closest("a,button,input,select,label")) return
                    router.push(rowHref(r))
                  } : undefined}
                >
                  {columns.map((c) => (
                    <TableCell key={c.key} className={cn(dense ? "py-1.5" : "py-2", "text-[13px]", c.align === "right" && "text-right tabular", c.align === "center" && "text-center", c.className)}>
                      {c.cell(r)}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {filtered.length > pageSize && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>
            {cur * pageSize + 1}–{Math.min(filtered.length, (cur + 1) * pageSize)} of {filtered.length}
          </span>
          <Button variant="outline" size="icon-sm" disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="Previous page">
            <ChevronLeftIcon />
          </Button>
          <Button variant="outline" size="icon-sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)} aria-label="Next page">
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </div>
  )
}

export const opts = (values: string[], label: (v: string) => string = (v) => v) => [...new Set(values)].filter(Boolean).sort().map((v) => ({ value: v, label: label(v) }))
