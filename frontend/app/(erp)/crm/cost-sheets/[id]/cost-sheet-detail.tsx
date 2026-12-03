"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeftIcon, CheckIcon, FileSignatureIcon, SendIcon, XIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { createQuotation, submitCostSheet, updateCostLine } from "@/lib/crm"
import { approveCostSheet, rejectCostSheet } from "@/lib/workflow"
import { fmtDateTime, labelize, num, pct } from "@/lib/format"
import type { CostLine } from "@/lib/types"
import { Guard, Can, useSession } from "@/components/erp/session"
import { PageHeader, Section, KV, StatusBadge, Mono, Money, Masked, EmptyState, Callout, Bar, RowLink, useMoney } from "@/components/erp/ui"
import { WithParams } from "@/components/erp/params"
import { useRun } from "@/components/erp/actions"
import { useSeesCost } from "../cost-sheets-view"
import { Button } from "@/components/ui/button"
import { useZodForm, ZField, ZForm, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { money, optText, z } from "@/lib/validation"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function CostSheetDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="crm.cost_sheet.view" module="M1">
      <WithParams params={params}>{({ id }) => <Sheet id={id} />}</WithParams>
    </Guard>
  )
}

function Sheet({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const router = useRouter()
  const { can, ownWork } = useSession()
  const seesCost = useSeesCost()
  const m = useMoney()
  const cs = db.cost_sheets.find((c) => c.id === id)
  if (!cs) return <EmptyState title="Cost sheet not found" />
  const inq = db.inquiries.find((i) => i.id === cs.inquiry_id)!
  const cust = ix.party.get(inq.customer_id ?? "")
  const quote = db.quotations.find((q) => q.cost_sheet_id === cs.id)
  const below = cs.margin_pct < cs.min_margin_pct
  const editable = (cs.status === "DRAFT" || cs.status === "REJECTED") && can("crm.cost_sheet.create")
  const reimb = cs.lines.filter((l) => l.is_reimbursable)
  const taxable = cs.lines.filter((l) => !l.is_reimbursable)
  const sum = (ls: CostLine[], k: "buy_bdt" | "sell_bdt") => ls.reduce((s, l) => s + l[k], 0)
  const isMaker = ownWork(cs.created_by)

  const quoteIt = async () => {
    let qid: string | null = null
    const ok = await run((p) => {
      const r = createQuotation(cs.id, p)
      qid = r.id
      return r.error
    }, "Quotation drafted")
    if (ok && qid) router.push(`/crm/quotations/${qid}`)
  }

  return (
    <>
      <Link href="/crm/cost-sheets" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Cost sheets
      </Link>
      <PageHeader
        eyebrow="M1 · CRM"
        steps="Step 2"
        title={
          <span className="flex flex-wrap items-center gap-3">
            <Mono className="text-xl">{cs.cs_no}</Mono> <span className="text-base font-normal text-muted-foreground">v{cs.version}</span> <StatusBadge value={cs.status} />
          </span>
        }
        description={
          <>
            {cust?.name ?? inq.lead_name} · {inq.commodity} · inquiry <RowLink href={`/crm/inquiries/${inq.id}`}>{inq.inq_no}</RowLink>
          </>
        }
        actions={
          <>
            {cs.status === "PENDING_APPROVAL" && (
              <Can cap="crm.cost_sheet.approve_discount">
                <Button variant="outline" onClick={() => run((p) => rejectCostSheet(cs.id, p), "Cost sheet returned to Pricing")}>
                  <XIcon /> Reject
                </Button>
                <Button onClick={() => run((p) => approveCostSheet(cs.id, p), "Below-floor margin approved (SOD-01)")}>
                  <CheckIcon /> Approve discount
                </Button>
              </Can>
            )}
            {cs.status === "APPROVED" && !quote && (
              <Can cap="crm.quotation.create">
                <Button onClick={quoteIt}>
                  <FileSignatureIcon /> Create quotation
                </Button>
              </Can>
            )}
            {quote && (
              <Button variant="outline" nativeButton={false} render={<Link href={`/crm/quotations/${quote.id}`} />}>
                Quotation {quote.qt_no}
              </Button>
            )}
          </>
        }
      />

      {cs.status === "FROZEN" && (
        <div className="mb-4">
          <Callout tone="good" title="Frozen as the Job Cost Baseline">
            The quote was won, so this sheet is now read-only. Job costing (Step 29) compares actual costs against it.
          </Callout>
        </div>
      )}
      {cs.status === "PENDING_APPROVAL" && (
        <div className="mb-4">
          <Callout tone="warning" title={`Below the ${cs.min_margin_pct}% margin floor: awaiting approval`}>
            Reason given: “{cs.approval_reason}”. The quote can’t be sent until a Branch Manager or Management approves.
            {isMaker && " You prepared this sheet, so you can’t approve it (SOD-01)."}
          </Callout>
        </div>
      )}

      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <SummaryTile label="Total sell (to customer)" value={m.fmt(cs.total_sell_bdt)} />
        <SummaryTile label="Total buy" value={seesCost ? m.fmt(cs.total_buy_bdt) : <Masked />} />
        <SummaryTile label="Service margin" value={seesCost ? m.fmt(cs.margin_bdt) : <Masked />} hint="Taxable lines only; pass-through excluded" />
        <div className="rounded-xl border bg-card p-3">
          <div className="text-xs text-muted-foreground">Margin vs floor</div>
          {seesCost ? (
            <>
              <div className={`mt-1 text-lg font-semibold tabular ${below ? "text-red-700" : "text-emerald-700"}`}>
                {pct(cs.margin_pct)} <span className="text-xs font-normal text-muted-foreground">/ floor {cs.min_margin_pct}%</span>
              </div>
              <div className="mt-2">
                <Bar value={cs.margin_pct} max={Math.max(30, cs.margin_pct)} tone={below ? "red" : "green"} />
              </div>
            </>
          ) : (
            <div className="mt-1">
              <Masked />
            </div>
          )}
        </div>
      </div>

      <Section title="Cost lines" description={editable ? "Edit sell prices; totals and margin recalculate when you leave the field or press Enter." : "Buy amounts in foreign currency are converted at the customs FX rate."} contentClassName="px-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Category</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead className="text-right">Buy (orig.)</TableHead>
              <TableHead className="text-right">Buy BDT</TableHead>
              <TableHead className="text-right">Sell BDT</TableHead>
              <TableHead className="pr-4">Type</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cs.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell className="pl-4 text-xs whitespace-nowrap">{labelize(l.category)}</TableCell>
                <TableCell className="max-w-80 text-sm">{l.description}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{ix.party.get(l.vendor_id ?? "")?.name ?? "—"}</TableCell>
                <TableCell className="text-right text-xs tabular">{seesCost ? (l.buy_currency === "BDT" ? "—" : `${l.buy_currency} ${num(l.buy_amount, 2, "intl")} @ ${l.fx_rate}`) : <Masked />}</TableCell>
                <TableCell className="text-right">{seesCost ? <Money value={l.buy_bdt} /> : <Masked />}</TableCell>
                <TableCell className="text-right">
                  {editable && !l.is_reimbursable ? <SellInput line={l} onCommit={(v) => run((p) => updateCostLine(cs.id, l.id, v, p), "Sell price updated")} /> : <Money value={l.sell_bdt} />}
                </TableCell>
                <TableCell className="pr-4">
                  <StatusBadge value={l.is_reimbursable ? "R" : "T"} tone={l.is_reimbursable ? "gray" : "blue"} label={l.is_reimbursable ? "Pass-through" : `Taxable${l.service_code ? ` · ${l.service_code}` : ""}`} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="pl-4" colSpan={4}>Pass-through (reimbursable, no VAT)</TableCell>
              <TableCell className="text-right">{seesCost ? <Money value={sum(reimb, "buy_bdt")} /> : <Masked />}</TableCell>
              <TableCell className="text-right"><Money value={sum(reimb, "sell_bdt")} /></TableCell>
              <TableCell />
            </TableRow>
            <TableRow>
              <TableCell className="pl-4" colSpan={4}>Agency services (taxable, 15% VAT on invoice)</TableCell>
              <TableCell className="text-right">{seesCost ? <Money value={sum(taxable, "buy_bdt")} /> : <Masked />}</TableCell>
              <TableCell className="text-right"><Money value={sum(taxable, "sell_bdt")} /></TableCell>
              <TableCell />
            </TableRow>
          </TableFooter>
        </Table>
      </Section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Section title="Approval trail">
          <KV
            cols={1}
            items={[
              ["Prepared by", `${ix.user.get(cs.created_by)?.name ?? "—"} · ${fmtDateTime(cs.created_at)}`],
              ["FX (USD → BDT)", cs.fx_rate_usd],
              ["Margin floor", `${cs.min_margin_pct}% (configurable)`],
              ["Below-floor reason", cs.approval_reason ?? "—"],
              ["Approved", cs.approved_at ? `${ix.user.get(cs.approved_by ?? "")?.name ?? "Auto (at or above floor)"} · ${fmtDateTime(cs.approved_at)}` : "—"],
            ]}
          />
        </Section>
        {editable && (
          <Section title="Submit" description={below ? "Below the floor: add a justification for the approver." : "At or above the floor: approves automatically."}>
            <SubmitForm key={String(below)} below={below} onSubmit={(reason) => run((p) => submitCostSheet(cs.id, reason, p), below ? "Sent for discount approval" : "Cost sheet approved")} />
          </Section>
        )}
      </div>
    </>
  )
}

function SummaryTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular">{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  )
}

const submitSchema = z.object({ below: z.boolean(), reason: optText("Justification", 500) }).refine((v) => !v.below || v.reason.length >= 15, {
  path: ["reason"],
  message: "Explain why the margin is below the floor (at least 15 characters)",
})

function SubmitForm({ below, onSubmit }: { below: boolean; onSubmit: (reason: string) => unknown }) {
  const form = useZodForm(submitSchema, { below, reason: "" })
  return (
    <ZForm form={form} className="grid gap-3" onSubmit={(v) => onSubmit(v.below ? v.reason : "")}>
      {below && <ZTextarea name="reason" label="Justification for the approver" placeholder="e.g. Strategic account, matching competitor quote for annual contract" />}
      <ZSubmit className="justify-self-start">
        <SendIcon /> {below ? "Submit for approval" : "Submit & approve"}
      </ZSubmit>
    </ZForm>
  )
}

const sellSchema = z.object({ sell: money("Sell price") })

/** Inline sell-price cell: validates as you type, saves on blur or Enter when valid. */
function SellInput({ line, onCommit }: { line: CostLine; onCommit: (v: number) => void }) {
  const form = useZodForm(sellSchema, { sell: line.sell_bdt }, "onChange")
  const commit = form.handleSubmit((v) => {
    const n = Math.round(v.sell * 100) / 100
    if (n !== line.sell_bdt) onCommit(n)
  })
  return (
    <ZForm form={form} className="ml-auto w-32" onSubmit={() => commit()}>
      <ZField name="sell">
        {(a) => (
          <Input
            {...a}
            {...form.register("sell", { valueAsNumber: true, onBlur: () => void commit() })}
            type="number"
            min={0}
            step="any"
            aria-label={`Sell price for ${line.description}`}
            className="h-7 text-right tabular"
            inputMode="decimal"
          />
        )}
      </ZField>
    </ZForm>
  )
}
