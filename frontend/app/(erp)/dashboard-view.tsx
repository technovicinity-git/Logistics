"use client"

import Link from "next/link"
import { useMemo } from "react"
import { ArrowRightIcon, CheckCheckIcon, FileCheck2Icon, PercentIcon, TimerIcon, TruckIcon, WalletIcon, TrendingUpIcon, AnchorIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds, useScopedJobs } from "@/lib/lookups"
import { computeKpis, STAGE_PHASE, BUCKETS, ageingBucket, outstanding } from "@/lib/kpi"
import { computeAlerts } from "@/lib/alerts"
import { pendingApprovals } from "@/lib/workflow"
import { lineClock, portClock } from "@/lib/demurrage"
import { reference } from "@/lib/seed"
import { fmtDateTime, pct, relative, labelize } from "@/lib/format"
import { useSession, Guard } from "@/components/erp/session"
import { PageHeader, Section, Stat, StatusBadge, Money, useMoney, Mono, EmptyState } from "@/components/erp/ui"
import { ChartView } from "@/components/erp/chart"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

const PHASE_SHORT: Record<number, string> = { 2: "Job & docs", 3: "Freight", 4: "Customs & port", 5: "Transport", 7: "Billing & close" }

export function DashboardView() {
  return (
    <Guard>
      <Dashboard />
    </Guard>
  )
}

function Dashboard() {
  const db = useDB()
  const ix = useIndex()
  const jobs = useScopedJobs()
  const jobIds = useScopedJobIds()
  const { perms, can } = useSession()
  const m = useMoney()
  const k = useMemo(() => computeKpis(db, jobs), [db, jobs])
  const alerts = useMemo(() => computeAlerts(db, ix, jobIds), [db, ix, jobIds])
  const approvals = useMemo(() => pendingApprovals(db, jobIds).filter((a) => can(a.cap)), [db, jobIds, can])

  const pipeline = useMemo(() => {
    const phases = reference.process.phases.filter((p) => p.phase >= 2 && p.phase <= 7 && p.phase !== 6)
    const active = jobs.filter((j) => j.status === "ACTIVE")
    return {
      labels: phases.map((p) => `P${p.phase} ${PHASE_SHORT[p.phase]}`),
      series: [
        { label: "Import", data: phases.map((p) => active.filter((j) => j.direction === "IMPORT" && STAGE_PHASE[j.stage] === p.phase).length), slot: 1 },
        { label: "Export", data: phases.map((p) => active.filter((j) => j.direction === "EXPORT" && STAGE_PHASE[j.stage] === p.phase).length), slot: 2 },
      ],
    }
  }, [jobs])

  const ageing = useMemo(() => {
    const inv = db.invoices.filter((i) => jobIds.has(i.job_id) && outstanding(i) > 0)
    return { labels: [...BUCKETS], series: [{ label: "Outstanding", data: BUCKETS.map((b) => inv.filter((i) => ageingBucket(i) === b).reduce((s, i) => s + outstanding(i), 0)), slot: 1 }] }
  }, [db.invoices, jobIds])

  const watch = useMemo(
    () =>
      db.containers
        .filter((c) => jobIds.has(c.job_id) && c.landed_at && (!c.gate_out_at || !c.empty_returned_at))
        .map((c) => ({ c, port: portClock(c, ix.portTariff.get(c.port_code)), line: lineClock(c, c.carrier_id ? ix.lineSchedule.get(c.carrier_id) : undefined) }))
        .sort((a, b) => (a.port.hours_to_expiry ?? 1e9) - (b.port.hours_to_expiry ?? 1e9))
        .slice(0, 7),
    [db.containers, jobIds, ix],
  )

  const fmtShort = useMemo(() => (v: number) => m.short(v), [m])
  const fmtInt = useMemo(() => (v: number) => String(v), [])
  const firstName = perms?.user.name.split(" ")[0]

  return (
    <>
      <PageHeader
        eyebrow={perms?.role.name}
        title={`Good morning, ${firstName}`}
        description={`${jobs.filter((j) => j.status === "ACTIVE").length} active jobs in your scope · ${alerts.filter((a) => a.severity === "critical").length} critical alerts · ${approvals.length} approvals waiting for you`}
        actions={
          <>
            {can("jobs.job.create") && (
              <Button nativeButton={false} render={<Link href="/crm/quotations" />} variant="outline">Convert won quote → job</Button>
            )}
            {can("crm.inquiry.create") && <Button nativeButton={false} render={<Link href="/crm/inquiries/new" />}>New inquiry</Button>}
          </>
        }
      />

      {/* FR-MIS-001: the seven KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        <Stat label="Quote conversion" icon={<PercentIcon />} value={pct(k.conversion.value)} hint={`${k.conversion.won} won / ${k.conversion.sent} sent`} href="/mis" />
        <Stat label="Document accuracy" icon={<FileCheck2Icon />} value={pct(k.docAccuracy.value)} hint={`${k.docAccuracy.total - k.docAccuracy.clean} with discrepancy`} tone={k.docAccuracy.clean < k.docAccuracy.total ? "warning" : "good"} href="/jobs/documents" />
        <Stat label="Clearance turnaround" icon={<AnchorIcon />} value={k.clearance.value != null ? `${k.clearance.value.toFixed(1)} d` : "—"} hint={`landing → OOC, ${k.clearance.n} GDs`} href="/customs/declarations" />
        <Stat label="D&D cost ratio" icon={<TimerIcon />} value={pct(k.ddRatio.value, 2)} hint={<>{m.short(k.ddRatio.dd)} incurred</>} tone={k.ddRatio.dd > 0 ? "warning" : "good"} href="/customs/demurrage" />
        <Stat label="On-time delivery" icon={<TruckIcon />} value={pct(k.otd.value)} hint={`${k.otd.onTime}/${k.otd.total} PODs on time`} href="/transport/pods" />
        <Stat label="Job margin variance" icon={<TrendingUpIcon />} value={<Money value={k.margin.variance} sensitive short />} hint={k.margin.variancePct != null ? `${k.margin.variancePct > 0 ? "+" : ""}${k.margin.variancePct.toFixed(1)}% vs estimate (${k.margin.n} jobs)` : "no billed jobs"} tone={k.margin.variance < 0 ? "warning" : "good"} href="/finance/job-costing" />
        <Stat label="Receivable days (DSO)" icon={<WalletIcon />} value={k.dso.value != null ? `${Math.round(k.dso.value)} d` : "—"} hint={<>{m.short(k.dso.ending)} outstanding</>} href="/finance/receivables" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Section title="Live job pipeline by phase" description="Active jobs by the phase their current stage sits in (Phase 6 runs alongside Phase 5 when contracted)." className="xl:col-span-2">
          <ChartView title="Phase" labels={pipeline.labels} series={pipeline.series} stacked height={230} format={fmtInt} />
        </Section>
        <Section title="Alerts" description="Highest severity first" action={<Link className="text-xs text-primary hover:underline" href="#" onClick={(e) => { e.preventDefault(); (document.querySelector('[aria-label^="Alerts:"]') as HTMLButtonElement)?.click() }}>View all {alerts.length}</Link>}>
          <ul className="space-y-1.5">
            {alerts.slice(0, 7).map((a) => (
              <li key={a.id}>
                <Link href={a.href} className="flex items-start gap-2 rounded-md p-1.5 hover:bg-muted">
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.severity === "critical" ? "bg-[var(--status-critical)]" : a.severity === "warning" ? "bg-[var(--status-warning)]" : "bg-[var(--series-1)]")} aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-medium"><span className="sr-only">{a.severity}: </span>{a.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{a.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
            {alerts.length === 0 && <EmptyState title="All clear in your scope" />}
          </ul>
        </Section>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Section title="Demurrage-at-risk watchlist" description="Dual clocks per container: port storage (Clock A) and line detention (Clock B) run independently." className="xl:col-span-2" action={<Link href="/customs/demurrage" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">Open engine <ArrowRightIcon className="size-3" /></Link>}>
          {watch.length === 0 ? (
            <EmptyState title="No landed containers in your scope" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-1.5 font-medium">Container</th>
                    <th className="font-medium">Job</th>
                    <th className="font-medium">Port clock</th>
                    <th className="font-medium">Line clock</th>
                    <th className="text-right font-medium">Accrued (USD)</th>
                  </tr>
                </thead>
                <tbody>
                  {watch.map(({ c, port, line }) => (
                    <tr key={c.container_no} className="border-b last:border-0">
                      <td className="py-1.5"><Mono>{c.container_no}</Mono> <span className="text-xs text-muted-foreground">{c.type}</span></td>
                      <td><Link className="text-primary hover:underline" href={`/jobs/${c.job_id}?tab=customs`}>{ix.job.get(c.job_id)?.job_no.slice(-9)}</Link></td>
                      <td><ClockCell r={port} /></td>
                      <td><ClockCell r={line} /></td>
                      <td className="text-right tabular">{(port.accrued_usd + line.accrued_usd).toFixed(0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
        <Section title="Receivables ageing" description="Outstanding on finalized invoices (FR-FIN-006)">
          <ChartView title="Bucket (days)" labels={ageing.labels} series={ageing.series} height={200} format={fmtShort} />
        </Section>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Section title="Waiting for your approval" action={<Link href="/approvals" className="text-xs text-primary hover:underline">Approvals inbox</Link>} className="xl:col-span-1">
          {approvals.length === 0 ? (
            <EmptyState icon={<CheckCheckIcon />} title="Nothing to approve">Items you created are routed to another approver (maker-checker).</EmptyState>
          ) : (
            <ul className="divide-y">
              {approvals.slice(0, 6).map((a) => (
                <li key={a.id} className="py-2">
                  <Link href={a.href} className="block hover:underline">
                    <div className="flex items-center justify-between gap-2 text-[13px] font-medium">
                      <span className="truncate">{a.title}</span>
                      {a.amount != null && <Money value={a.amount} short className="text-xs text-muted-foreground" />}
                    </div>
                  </Link>
                  <div className="text-xs text-muted-foreground">{a.kind} · {a.rule} · {relative(a.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Recent activity (immutable audit trail)" className="xl:col-span-2" action={can("audit.view") ? <Link href="/admin/audit" className="text-xs text-primary hover:underline">Audit log</Link> : undefined}>
          <ul className="divide-y text-[13px]">
            {db.audit_events.slice(0, 8).map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-1.5">
                <span className="w-32 shrink-0 text-xs text-muted-foreground">{fmtDateTime(e.at)}</span>
                <span className="w-36 shrink-0 truncate">{ix.user.get(e.actor_id)?.name ?? "system"}</span>
                <span className="min-w-0 flex-1 truncate"><Mono>{e.action}</Mono> · {e.entity_ref}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  )
}

function ClockCell({ r }: { r: ReturnType<typeof portClock> }) {
  if (r.state === "STOPPED") return <StatusBadge value="STOPPED" label="Stopped" />
  if (r.state === "CHARGING") return <span className="inline-flex items-center gap-1.5"><StatusBadge value="CHARGING" label={`Charging · day ${r.chargeable_days}`} /></span>
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusBadge value={r.alert === "NONE" ? "IN_FREE_TIME" : r.alert} label={r.alert === "NONE" ? "Free time" : labelize(r.alert === "T24" ? "≤24h left" : "≤48h left")} />
      <span className="text-xs text-muted-foreground">{relative(r.free_until)}</span>
    </span>
  )
}
