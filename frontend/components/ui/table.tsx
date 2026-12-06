"use client"

import * as React from "react"
import { cn } from "cn"

/** Read a cell as a sortable value: numbers (৳, commas, %, Lakh "L" / Crore "Cr"), dates, else text. */
function cellValue(td: Element | undefined): number | string {
  const raw = (td?.textContent ?? "").trim()
  if (!raw || raw === "—" || raw === "-") return ""
  const m = raw.replace(/[৳$,\s]/g, "").match(/^(-?−?\d+(?:\.\d+)?)(%|L|Cr|Cr\.|t|kg|km|d|h)?$/i)
  if (m) {
    const n = Number(m[1].replace("−", "-"))
    const unit = (m[2] ?? "").toLowerCase()
    return unit === "l" ? n * 1e5 : unit.startsWith("cr") ? n * 1e7 : n
  }
  if (/\d{4}/.test(raw) && /[a-z]{3}/i.test(raw)) {
    const t = Date.parse(raw.replace(/,\s*/, " ").split(" · ")[0])
    if (!Number.isNaN(t)) return t
  }
  return raw.toLowerCase()
}

/** Click any header of a plain table to sort its rows (asc → desc → original order).
 * Tables that sort themselves (DataTable) pass data-sort="off". Rows that span the whole
 * table (empty states, group headers) stay where they are. */
function useHeaderSort(ref: React.RefObject<HTMLTableElement | null>) {
  React.useEffect(() => {
    const table = ref.current
    if (!table || table.dataset.sort === "off") return
    const heads = () => Array.from(table.querySelectorAll<HTMLTableCellElement>(":scope > thead > tr:last-child > th"))
    let state: { col: number; dir: 1 | -1 } | null = null
    // Our own row moves must not look like a React re-render (that would loop forever).
    let obs: MutationObserver | null = null
    const apply = () => {
      const body = table.tBodies[0]
      if (!body) return
      const cols = heads().length
      const rows = Array.from(body.rows)
      if (!rows.some((r) => r.dataset.order)) rows.forEach((r, i) => (r.dataset.order = String(i)))
      if (rows.some((r) => r.cells.length !== cols)) return // grouped / expandable / empty: leave as rendered
      const sorted = [...rows].sort((a, b) => {
        if (!state) return Number(a.dataset.order) - Number(b.dataset.order)
        const x = cellValue(a.cells[state.col]), y = cellValue(b.cells[state.col])
        if (x === "" && y !== "") return 1
        if (y === "" && x !== "") return -1
        return (x < y ? -1 : x > y ? 1 : 0) * state.dir
      })
      sorted.forEach((r) => body.appendChild(r))
      obs?.takeRecords()
    }
    const regular = () => {
      const h = heads().length
      const rows = Array.from(table.tBodies[0]?.rows ?? [])
      return rows.length > 1 && rows.every((r) => r.cells.length === h)
    }
    const mark = () => heads().forEach((th, i) => {
      if (!th.textContent?.trim() || !regular()) {
        delete th.dataset.sortable
        th.removeAttribute("aria-sort")
        return
      }
      th.dataset.sortable = ""
      th.setAttribute("aria-sort", state?.col === i ? (state.dir === 1 ? "ascending" : "descending") : "none")
    })
    const onClick = (e: MouseEvent) => {
      const th = (e.target as HTMLElement).closest("th")
      if (!th || th.closest("table") !== table || (e.target as HTMLElement).closest("button,input,select,a,label")) return
      const i = heads().indexOf(th as HTMLTableCellElement)
      if (i < 0 || th.dataset.sortable === undefined) return
      state = state?.col !== i ? { col: i, dir: 1 } : state.dir === 1 ? { col: i, dir: -1 } : null
      mark()
      apply()
    }
    mark()
    table.addEventListener("click", onClick)
    // React re-renders rows (new data): forget the old positions and re-apply the current sort.
    obs = new MutationObserver(() => {
      table.tBodies[0]?.querySelectorAll("tr").forEach((r) => delete r.dataset.order)
      mark()
      if (state) apply()
    })
    if (table.tBodies[0]) obs.observe(table.tBodies[0], { childList: true })
    return () => {
      table.removeEventListener("click", onClick)
      obs?.disconnect()
    }
  }, [ref])
}

function Table({ className, ...props }: React.ComponentProps<"table">) {
  const ref = React.useRef<HTMLTableElement>(null)
  useHeaderSort(ref)
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        ref={ref}
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
