"use client"

import Link from "next/link"
import { useMemo } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeftIcon, CalculatorIcon, FileTextIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex, placeName } from "@/lib/lookups"
import { buildCostSheet, chargeable, creditGate } from "@/lib/crm"
import { fmtDateTime, MODE_LABEL, num, usd, labelize } from "@/lib/format"
import { Guard, Can } from "@/components/erp/session"
import { PageHeader, Section, KV, StatusBadge, Mono, Money, EmptyState, RowLink, Callout } from "@/components/erp/ui"
import { LeadBanner } from "@/components/erp/customer-dialog"
import { MarkLostButton } from "@/components/erp/mark-lost-dialog"
import { CreditGatePanel } from "@/components/erp/crm-bits"
import { WithParams } from "@/components/erp/params"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function InquiryDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="crm.inquiry.view" module="M1">
      <WithParams params={params}>{({ id }) => <Inquiry id={id} />}</WithParams>
    </Guard>
  )
}

function Inquiry({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const router = useRouter()
  const inq = db.inquiries.find((i) => i.id === id)
  const sheets = useMemo(() => db.cost_sheets.filter((c) => c.inquiry_id === id), [db.cost_sheets, id])
  const quotes = useMemo(() => db.quotations.filter((q) => q.inquiry_id === id), [db.quotations, id])
  const job = db.jobs.find((j) => j.inquiry_id === id)
  if (!inq) return <EmptyState title="Inquiry not found">It may belong to a branch outside your scope.</EmptyState>
  const cust = ix.party.get(inq.customer_id ?? "")
  const ch = chargeable(inq.mode, inq.gross_weight_kg, inq.volume_cbm)
  const gate = creditGate(db, inq.customer_id, sheets[0] ? sheets[0].lines.filter((l) => !l.is_reimbursable).reduce((s, l) => s + l.sell_bdt, 0) * 1.15 : 0, inq.direction)
  const tariff = ix.tariff.get(inq.hs_code)

  const build = async () => {
    let newId: string | null = null
    const ok = await run((p) => {
      const r = buildCostSheet(inq.id, p)
      newId = r.id
      return r.error
    }, "Cost sheet drafted from rate cards")
    if (ok && newId) router.push(`/crm/cost-sheets/${newId}`)
  }

  return (
    <>
      <Link href="/crm/inquiries" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Inquiries
      </Link>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 1"
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Mono className="text-xl">{inq.inq_no}</Mono> <StatusBadge value={inq.status} />
          </span>
        }
        description={`${cust?.name ?? `${inq.lead_name} (lead)`} · ${inq.commodity}`}
        actions={
          <>
            {inq.status === "NEW" && (
              <Can cap="crm.cost_sheet.create">
                <Button onClick={build}>
                  <CalculatorIcon /> Build cost sheet
                </Button>
              </Can>
            )}
            {(inq.status === "NEW" || inq.status === "COSTING" || inq.status === "QUOTED") && (
              <Can cap="crm.inquiry.create">
                <MarkLostButton inquiryId={inq.id} inquiryNo={inq.inq_no} />
              </Can>
            )}
          </>
        }
      />
      {!inq.customer_id && inq.status !== "LOST" && (
        <Can cap="crm.customer.create">
          <LeadBanner inquiryId={inq.id} leadName={inq.lead_name ?? "Lead"} branchId={inq.branch_id} />
        </Can>
      )}
      {inq.status === "LOST" && (
        <div className="mb-4">
          <Callout tone="critical" title="Inquiry lost">
            {inq.lost_reason ?? "No reason was recorded."}
            {inq.lost_at && <span className="block text-xs opacity-80">Marked lost {fmtDateTime(inq.lost_at)}{inq.lost_by ? ` by ${ix.user.get(inq.lost_by)?.name ?? "—"}` : ""}</span>}
          </Callout>
        </div>
      )}
      {job && (
        <div className="mb-4">
          <Callout tone="good" title={`Converted to job ${job.job_no}`} action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href={`/jobs/${job.id}`} />}>Open job</Button>}>
            Opened {fmtDateTime(job.opened_at)} against work order {job.work_order_no}.
          </Callout>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="Cargo profile">
            <KV
              cols={3}
              items={[
                ["Direction", labelize(inq.direction)],
                ["Mode", MODE_LABEL[inq.mode]],
                ["Incoterm", inq.incoterm],
                ["Origin", `${placeName(ix, inq.origin)} (${inq.origin})`],
                ["Destination", `${placeName(ix, inq.destination)} (${inq.destination})`],
                ["Branch", ix.branch.get(inq.branch_id)?.name],
                ["HS code", <Mono key="hs">{inq.hs_code}</Mono>],
                ["Tariff line", tariff?.description ?? "Not in tariff master"],
                ["Permits", tariff?.permits.length ? tariff.permits.join(", ") : "None"],
                ["Packages", num(inq.packages)],
                ["Gross / net", `${num(inq.gross_weight_kg)} / ${num(inq.net_weight_kg)} kg`],
                ["Volume", `${num(inq.volume_cbm, 2)} CBM`],
                ["Containers", inq.containers.length ? inq.containers.map((c) => `${c.count} × ${c.type}`).join(", ") : "—"],
                ["Cargo value", usd(inq.cargo_value_usd)],
                ["Scope", [inq.warehousing && "Warehousing", inq.bonded && "Bonded", "C&F", "Transport"].filter(Boolean).join(" · ")],
              ]}
            />
          </Section>
          <Section title="Cost sheets" description="Step 2 · itemized buy/sell from rate cards">
            {sheets.length ? (
              <ul className="divide-y text-sm">
                {sheets.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <FileTextIcon className="size-4 text-muted-foreground" />
                    <RowLink href={`/crm/cost-sheets/${c.id}`}>{c.cs_no}</RowLink>
                    <span className="text-muted-foreground">v{c.version}</span>
                    <span className="ml-auto">
                      <Money value={c.total_sell_bdt} />
                    </span>
                    <StatusBadge value={c.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No cost sheet yet. Pricing builds one from the effective rate cards.</p>
            )}
          </Section>
          <Section title="Quotations" description="Step 3 · versioned quotes sent to the customer">
            {quotes.length ? (
              <ul className="divide-y text-sm">
                {quotes.map((q) => (
                  <li key={q.id} className="flex items-center gap-3 py-2">
                    <RowLink href={`/crm/quotations/${q.id}`}>{q.qt_no}</RowLink>
                    <span className="text-muted-foreground">valid to {q.valid_until}</span>
                    <span className="ml-auto">
                      <Money value={q.total_bdt} />
                    </span>
                    <StatusBadge value={q.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No quotation yet.</p>
            )}
          </Section>
        </div>
        <div className="space-y-4">
          <Section title="Chargeable weight" description="FR-CRM-002 · configurable divisors">
            <KV
              cols={1}
              items={[
                ["Gross weight", `${num(inq.gross_weight_kg)} kg`],
                ["Volumetric weight", ch.volumetric != null ? `${num(ch.volumetric, 2)} kg` : "n/a"],
                ["Chargeable", ch.chargeable != null ? <b key="c">{num(ch.chargeable, 2)} kg</b> : ch.basis],
                ["Basis", ch.basis],
              ]}
            />
          </Section>
          {cust ? <CreditGatePanel checks={gate.checks} ok={gate.ok} /> : <Callout tone="warning" title="Lead without KYC">Convert the lead to a customer (BIN, TIN, trade licence, IRC/ERC) before a job can be opened.</Callout>}
        </div>
      </div>
    </>
  )
}
