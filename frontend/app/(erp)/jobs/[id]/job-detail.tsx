"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowLeftIcon, FlagIcon, LockIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, useScopedJobIds, placeName } from "@/lib/lookups"
import { MODE_LABEL, labelize } from "@/lib/format"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, StatusBadge, Mono, EmptyState } from "@/components/erp/ui"
import { WithParams } from "@/components/erp/params"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { JobOverview } from "@/components/erp/job/overview"
import { JobDocuments } from "@/components/erp/job/documents"
import { JobFreight } from "@/components/erp/job/freight"
import { JobCustoms } from "@/components/erp/job/customs"
import { JobTransport } from "@/components/erp/job/transport"
import { JobWarehouse } from "@/components/erp/job/warehouse"
import { JobFinance } from "@/components/erp/job/finance"
import { JobAudit } from "@/components/erp/job/audit"

export function JobDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="jobs.job.view" module="M2">
      <WithParams params={params}>{({ id }) => <Job id={id} />}</WithParams>
    </Guard>
  )
}

function Job({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const scoped = useScopedJobIds()
  const { sees, can } = useSession()
  const router = useRouter()
  const sp = useSearchParams()
  const job = db.jobs.find((j) => j.id === id)
  // Out-of-scope rows look exactly like missing ones (RBAC-007: 404, not 403)
  if (!job || !scoped.has(job.id)) return <EmptyState title="Job not found">It doesn’t exist or is outside your branch scope.</EmptyState>

  const tabs = [
    { v: "overview", l: "Overview", show: true },
    { v: "documents", l: "Documents & permits", show: true },
    { v: "freight", l: "Freight", show: sees("M3") },
    { v: "customs", l: job.direction === "IMPORT" ? "Customs & port" : "Customs (export)", show: sees("M4") },
    { v: "transport", l: "Transport", show: sees("M5") },
    { v: "warehouse", l: "Warehouse", show: job.enable_warehousing && sees("M6") },
    { v: "finance", l: "Costing & billing", show: sees("M7") || can("finance.job_cost.view_estimate") },
    { v: "audit", l: "Audit trail", show: true },
  ].filter((t) => t.show)
  const tab = tabs.some((t) => t.v === sp.get("tab")) ? sp.get("tab")! : "overview"

  return (
    <>
      <Link href="/jobs" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Job files
      </Link>
      <PageHeader
        eyebrow={`M2 · ${labelize(job.direction)} · ${MODE_LABEL[job.mode]} · ${ix.branch.get(job.branch_id)?.name}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Mono className="text-xl">{job.job_no}</Mono>
            <StatusBadge value={job.stage} />
            {job.discrepancy_open && (
              <StatusBadge value="DISCREPANCY_OPEN" label="Discrepancy open" />
            )}
            {job.legal_hold && <StatusBadge value="HELD" label="Legal hold" />}
            {job.golden_case && <StatusBadge value="GOLDEN" tone="violet" label={`Golden test ${job.golden_case}`} />}
          </span>
        }
        description={
          <>
            <Link href={`/crm/customers/${job.customer_id}`} className="font-medium text-foreground hover:underline">
              {ix.party.get(job.customer_id)?.name}
            </Link>{" "}
            · {job.commodity} · {placeName(ix, job.origin)} → {placeName(ix, job.destination)}
          </>
        }
        actions={
          <span className="flex items-center gap-3 text-xs text-muted-foreground">
            {job.discrepancy_open && <FlagIcon className="size-4 text-red-600" aria-hidden />}
            {job.legal_hold && <LockIcon className="size-4 text-amber-600" aria-hidden />}
            Step {job.step} of 35
          </span>
        }
      />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/jobs/${job.id}${v === "overview" ? "" : `?tab=${v}`}`, { scroll: false })}>
        <div className="mb-4 overflow-x-auto">
          <TabsList variant="line">
            {tabs.map((t) => (
              <TabsTrigger key={t.v} value={t.v}>
                {t.l}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="overview"><JobOverview job={job} /></TabsContent>
        <TabsContent value="documents"><JobDocuments job={job} /></TabsContent>
        <TabsContent value="freight"><JobFreight job={job} /></TabsContent>
        <TabsContent value="customs"><JobCustoms job={job} /></TabsContent>
        <TabsContent value="transport"><JobTransport job={job} /></TabsContent>
        <TabsContent value="warehouse"><JobWarehouse job={job} /></TabsContent>
        <TabsContent value="finance"><JobFinance job={job} /></TabsContent>
        <TabsContent value="audit"><JobAudit job={job} /></TabsContent>
      </Tabs>
    </>
  )
}
