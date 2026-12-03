"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { ArrowLeftIcon, PencilIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { creditGate } from "@/lib/crm"
import { ageingBucket, outstanding } from "@/lib/kpi"
import { fmtDate, labelize } from "@/lib/format"
import { Guard, Can } from "@/components/erp/session"
import { CustomerDialog } from "@/components/erp/customer-dialog"
import { Button } from "@/components/ui/button"
import { PageHeader, Section, KV, StatusBadge, Mono, Money, EmptyState, RowLink, Stat } from "@/components/erp/ui"
import { CreditGatePanel } from "@/components/erp/crm-bits"
import { WithParams } from "@/components/erp/params"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

export function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Guard cap="crm.customer.view">
      <WithParams params={params}>{({ id }) => <Customer id={id} />}</WithParams>
    </Guard>
  )
}

function Customer({ id }: { id: string }) {
  const db = useDB()
  const ix = useIndex()
  const c = ix.party.get(id)
  const jobs = useMemo(() => db.jobs.filter((j) => j.customer_id === id), [db.jobs, id])
  const invoices = useMemo(() => db.invoices.filter((i) => i.customer_id === id), [db.invoices, id])
  const quotes = useMemo(() => db.quotations.filter((q) => q.customer_id === id), [db.quotations, id])
  const [edit, setEdit] = useState(false)
  if (!c || c.type !== "CUSTOMER") return <EmptyState title="Customer not found" />
  const gate = creditGate(db, c.id, 0, c.erc_no && !c.irc_no ? "EXPORT" : "IMPORT")
  const ar = invoices.reduce((s, i) => s + outstanding(i), 0)

  return (
    <>
      <Link href="/crm/customers" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeftIcon className="size-4" /> Customers
      </Link>
      <PageHeader
        eyebrow={<Mono>{c.code}</Mono>}
        title={c.name}
        description={`${c.address} · since ${fmtDate(c.since)}`}
        actions={
          <Can cap="crm.customer.create">
            <Button variant="outline" onClick={() => setEdit(true)}><PencilIcon /> Edit customer</Button>
          </Can>
        }
      />
      <CustomerDialog open={edit} onOpenChange={setEdit} mode={{ kind: "edit", customer: c }} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Credit limit" value={<Money value={c.credit_limit_bdt} short />} hint={`${c.payment_terms_days}-day terms · stop at ${c.aging_stop_days} days`} />
        <Stat label="Exposure" value={<Money value={gate.exposure} short />} hint="AR + unbilled − advances" tone={gate.exposure > (c.credit_limit_bdt ?? 0) ? "critical" : "default"} />
        <Stat label="AR outstanding" value={<Money value={ar} short />} />
        <Stat label="Active jobs" value={jobs.filter((j) => j.status === "ACTIVE").length} hint={`${jobs.length} total`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Section title="KYC & registration">
            <KV
              cols={3}
              items={[
                ["BIN", <Mono key="b">{c.bin_no}</Mono>],
                ["TIN", <Mono key="t">{c.tin_no}</Mono>],
                ["IRC", c.irc_no ?? "—"],
                ["ERC", c.erc_no ?? "—"],
                ["Trade licence", `${c.trade_licence_no ?? "—"} (to ${fmtDate(c.trade_licence_expiry)})`],
                ["Importer class", labelize(c.importer_class)],
                ["AEO", c.aeo_status ? "Yes" : "No"],
                ["Bonded", c.bonded ? "Yes" : "No"],
                ["Tier", c.tier ?? "—"],
                ["Contact", c.contact_person],
                ["Phone", c.phone],
                ["Email", c.email],
              ]}
            />
            {c.credit_risk_notes && <p className="mt-3 rounded-md bg-amber-50 p-2 text-xs text-amber-900">Risk note: {c.credit_risk_notes}</p>}
          </Section>
          <Section title="Jobs" contentClassName="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Job</TableHead>
                  <TableHead>Commodity</TableHead>
                  <TableHead>Opened</TableHead>
                  <TableHead className="pr-4">Stage</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell className="pl-4"><RowLink href={`/jobs/${j.id}`}>{j.job_no}</RowLink></TableCell>
                    <TableCell className="max-w-64 truncate">{j.commodity}</TableCell>
                    <TableCell>{fmtDate(j.opened_at)}</TableCell>
                    <TableCell className="pr-4"><StatusBadge value={j.stage} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
          <Section title="Invoices" contentClassName="px-0">
            {invoices.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Invoice</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Outstanding</TableHead>
                    <TableHead className="pr-4">Ageing</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {invoices.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell className="pl-4"><RowLink href={`/finance/invoices/${i.id}`}>{i.inv_no}</RowLink></TableCell>
                      <TableCell>{fmtDate(i.issued_at)}</TableCell>
                      <TableCell className="text-right"><Money value={i.totals.grand} /></TableCell>
                      <TableCell className="text-right"><Money value={outstanding(i)} /></TableCell>
                      <TableCell className="pr-4">{outstanding(i) > 0 ? `${ageingBucket(i)} days` : <StatusBadge value={i.status} />}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="px-4 text-sm text-muted-foreground">No invoices yet.</p>
            )}
          </Section>
        </div>
        <div className="space-y-4">
          <CreditGatePanel checks={gate.checks} ok={gate.ok} />
          <Section title="Quotations">
            <ul className="divide-y text-sm">
              {quotes.map((q) => (
                <li key={q.id} className="flex items-center gap-2 py-1.5">
                  <RowLink href={`/crm/quotations/${q.id}`}>{q.qt_no}</RowLink>
                  <span className="ml-auto"><StatusBadge value={q.status} /></span>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </>
  )
}
