"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { AnchorIcon, DownloadIcon, FileCheck2Icon, PercentIcon, PrinterIcon, TimerIcon, TrendingUpIcon, TruckIcon, WalletIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { DEMO_NOW } from "@/lib/clock"
import { reference } from "@/lib/seed"
import { useIndex, useScopedJobs } from "@/lib/lookups"
import { computeKpis, jobMargin, type Kpis } from "@/lib/kpi"
import { MODE_LABEL, pct } from "@/lib/format"
import type { Job } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, Stat, Money, Masked, useMoney } from "@/components/erp/ui"
import { ChartView } from "@/components/erp/chart"
import { Button } from "@/components/ui/button"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function MisView() {
  return (
    <Guard cap="mis.dashboard.view" module="M8">
      <Mis />
    </Guard>
  )
}

const PERIODS = [
  { v: "90", label: "Last 90 days" },
  { v: "180", label: "Last 180 days" },
  { v: "365", label: "Last 12 months" },
  { v: "all", label: "All time" },
]

const kpiCells = (k: Kpis) => [
  pct(k.conversion.value),
  pct(k.docAccuracy.value),
  k.clearance.value != null ? `${k.clearance.value.toFixed(1)} d` : "—",
  pct(k.ddRatio.value, 2),
  pct(k.otd.value),
  k.margin.variancePct != null ? `${k.margin.variancePct > 0 ? "+" : ""}${k.margin.variancePct.toFixed(1)}%` : "—",
  k.dso.value != null ? `${Math.round(k.dso.value)} d` : "—",
]
const KPI_HEAD = ["Quote conversion", "Doc accuracy", "Clearance TAT", "D&D ratio", "On-time delivery", "Margin variance", "DSO"]

function Mis() {
  const db = useDB()
  const ix = useIndex()
  const scoped = useScopedJobs()
  const { margin, can } = useSession()
  const m = useMoney()
  const [branch, setBranch] = useState("")
  const [mode, setMode] = useState("")
  const [dir, setDir] = useState("")
  const [period, setPeriod] = useState("365")

  const jobs = useMemo(() => {
    const from = period === "all" ? 0 : DEMO_NOW.getTime() - Number(period) * 86_400_000
    return scoped.filter((j) => (!branch || j.branch_id === branch) && (!mode || j.mode === mode) && (!dir || j.direction === dir) && new Date(j.opened_at).getTime() >= from)
  }, [scoped, branch, mode, dir, period])
  const k = useMemo(() => computeKpis(db, jobs), [db, jobs])
  const branches = reference.branches.filter((b) => scoped.some((j) => j.branch_id === b.id))
  const byBranch = useMemo(() => branches.map((b) => ({ b, k: computeKpis(db, jobs.filter((j) => j.branch_id === b.id)), n: jobs.filter((j) => j.branch_id === b.id).length })), [db, jobs, branches])

  const months = useMemo(() => {
    const keys: string[] = []
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(DEMO_NOW.getUTCFullYear(), DEMO_NOW.getUTCMonth() - i, 1))
      keys.push(d.toISOString().slice(0, 7))
    }
    const label = (k: string) => new Date(`${k}-01T00:00:00Z`).toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" })
    return {
      labels: keys.map(label),
      series: [
        { label: "Import", slot: 1, data: keys.map((k) => jobs.filter((j) => j.direction === "IMPORT" && j.opened_at.startsWith(k)).length) },
        { label: "Export", slot: 2, data: keys.map((k) => jobs.filter((j) => j.direction === "EXPORT" && j.opened_at.startsWith(k)).length) },
      ],
    }
  }, [jobs])

  const byCustomer = useMemo(() => {
    const map = new Map<string, number>()
    for (const j of jobs) {
      const mm = jobMargin(db, j)
      map.set(j.customer_id, (map.get(j.customer_id) ?? 0) + (mm.actual ?? mm.est))
    }
    const top = [...map].sort((a, b) => b[1] - a[1]).slice(0, 8)
    return { labels: top.map(([c]) => ix.party.get(c)?.name.replace(/ (Ltd|Limited|Industries|Co\.)$/, "") ?? c), series: [{ label: "Service margin", slot: 1, data: top.map(([, v]) => Math.round(v)) }] }
  }, [db, jobs, ix])

  const byMode = useMemo(() => {
    const modes = Object.keys(MODE_LABEL).filter((md) => jobs.some((j) => j.mode === md))
    const agg = (md: string, f: (j: Job) => number) => jobs.filter((j) => j.mode === md).reduce((s, j) => s + f(j), 0)
    return {
      labels: modes.map((md) => MODE_LABEL[md]),
      series: [
        { label: "Estimated margin", slot: 1, data: modes.map((md) => Math.round(agg(md, (j) => jobMargin(db, j).est))) },
        { label: "Actual margin (billed)", slot: 2, data: modes.map((md) => Math.round(agg(md, (j) => jobMargin(db, j).actual ?? 0))) },
      ],
    }
  }, [db, jobs])

  const fleet = useMemo(() => {
    const owned = db.vehicles.filter((v) => v.ownership === "OWNED")
    const busy = owned.filter((v) => db.trips.some((t) => t.vehicle_id === v.id && ["DISPATCHED", "IN_TRANSIT"].includes(t.status)))
    return { owned: owned.length, busy: busy.length, blocked: owned.filter((v) => v.status !== "AVAILABLE").length }
  }, [db])

  const fmtShort = useMemo(() => (v: number) => m.short(v), [m])
  const fmtInt = useMemo(() => (v: number) => String(v), [])

  const exportCsv = () => {
    const rows = [["Scope", "Jobs", ...KPI_HEAD], ["All (filtered)", String(jobs.length), ...kpiCells(k)], ...byBranch.map((r) => [r.b.name, String(r.n), ...kpiCells(r.k)])]
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n")], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = "mis-kpis.csv"
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <PageHeader
        eyebrow="M8 · Management"
        steps="Step 31"
        title="MIS & KPIs"
        description="The seven SRS KPIs computed live from transactions, sliceable by period, branch, mode and direction; with the job pipeline, profitability and fleet utilization. Exports require mis.export (FR-MIS-001)."
        actions={
          <Can cap="mis.export" fallback={<span className="text-xs text-muted-foreground">Exports need mis.export</span>}>
            <Button size="sm" variant="outline" onClick={exportCsv}><DownloadIcon /> CSV</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><PrinterIcon /> PDF</Button>
          </Can>
        }
      />
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <NativeSelect value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period">
          {PERIODS.map((p) => <NativeSelectOption key={p.v} value={p.v}>{p.label}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="Branch">
          <NativeSelectOption value="">All branches</NativeSelectOption>
          {branches.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect value={mode} onChange={(e) => setMode(e.target.value)} aria-label="Mode">
          <NativeSelectOption value="">All modes</NativeSelectOption>
          {Object.entries(MODE_LABEL).map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Direction">
          <NativeSelectOption value="">Import & export</NativeSelectOption>
          <NativeSelectOption value="IMPORT">Import</NativeSelectOption>
          <NativeSelectOption value="EXPORT">Export</NativeSelectOption>
        </NativeSelect>
        <span className="self-center text-xs text-muted-foreground">{jobs.length} jobs in view</span>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Quote conversion" icon={<PercentIcon />} value={pct(k.conversion.value)} hint={`${k.conversion.won} won / ${k.conversion.sent} sent`} />
        <Stat label="Document accuracy" icon={<FileCheck2Icon />} value={pct(k.docAccuracy.value)} hint={`${k.docAccuracy.clean}/${k.docAccuracy.total} clean at Step 6`} />
        <Stat label="Clearance turnaround" icon={<AnchorIcon />} value={k.clearance.value != null ? `${k.clearance.value.toFixed(1)} d` : "—"} hint={`arrival → OOC, ${k.clearance.n} GDs`} />
        <Stat label="D&D cost ratio" icon={<TimerIcon />} value={pct(k.ddRatio.value, 2)} hint={<>{m.short(k.ddRatio.dd)} of {m.short(k.ddRatio.base)}</>} />
        <Stat label="On-time delivery" icon={<TruckIcon />} value={pct(k.otd.value)} hint={`${k.otd.onTime}/${k.otd.total} trips`} />
        <Stat label="Margin variance" icon={<TrendingUpIcon />} value={<Money value={k.margin.variance} sensitive short />} hint={margin && k.margin.variancePct != null ? `${k.margin.variancePct.toFixed(1)}% on ${k.margin.n} billed jobs` : "actual vs estimate"} tone={k.margin.variance < 0 ? "warning" : "default"} />
        <Stat label="Receivable days" icon={<WalletIcon />} value={k.dso.value != null ? `${Math.round(k.dso.value)} d` : "—"} hint={`${k.dso.periodDays}-day window`} />
      </div>

      <Section title="KPIs by branch" description="Same formulas, each branch’s jobs only" className="mt-4" contentClassName="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Branch</TableHead>
              <TableHead className="text-right">Jobs</TableHead>
              {KPI_HEAD.map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {byBranch.map((r) => (
              <TableRow key={r.b.id}>
                <TableCell className="pl-4">{r.b.name}</TableCell>
                <TableCell className="text-right tabular">{r.n}</TableCell>
                {kpiCells(r.k).map((c, i) => <TableCell key={i} className="text-right tabular">{i === 5 && !margin ? <Masked /> : c}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Section title="Jobs opened per month" description="Import vs export, last six months">
          <ChartView title="Month" labels={months.labels} series={months.series} stacked height={230} format={fmtInt} />
        </Section>
        <Section title="Profitability by mode" description="Service margin: frozen estimate vs actual on billed jobs">
          {margin ? <ChartView title="Mode" labels={byMode.labels} series={byMode.series} height={230} format={fmtShort} /> : <p className="text-sm text-muted-foreground"><Masked /> Margin figures need finance.job_cost.view_margin.</p>}
        </Section>
        <Section title="Top customers by service margin" description="Actual where billed, otherwise estimate">
          {margin ? <ChartView title="Customer" labels={byCustomer.labels} series={byCustomer.series} horizontal height={260} format={fmtShort} /> : <p className="text-sm text-muted-foreground"><Masked /> Margin figures need finance.job_cost.view_margin.</p>}
        </Section>
        <Section title="Fleet utilization" description="Owned vehicles right now (FR-MIS-002)">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="On a trip" value={`${fleet.busy}/${fleet.owned}`} hint={pct((fleet.busy / Math.max(1, fleet.owned)) * 100, 0)} href="/transport/trips" />
            <Stat label="Available" value={fleet.owned - fleet.busy - fleet.blocked} />
            <Stat label="Blocked / in maintenance" value={fleet.blocked} tone={fleet.blocked ? "warning" : "default"} href="/fleet" />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">Demurrage-at-risk watchlist and AR ageing are on the <Link className="text-primary hover:underline" href="/customs/demurrage">demurrage</Link> and <Link className="text-primary hover:underline" href="/finance/receivables">receivables</Link> pages.</p>
        </Section>
      </div>
      {!can("mis.export") && <p className="mt-4 text-xs text-muted-foreground">Your role can view but not export MIS data.</p>}
    </>
  )
}
