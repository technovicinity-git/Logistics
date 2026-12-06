"use client"

import { useState } from "react"
import { reference } from "@/lib/seed"
import { useDB } from "@/lib/store"
import { createCustomer, customerToInput, emptyCustomer, IMPORTER_CLASSES, linkLeadToCustomer, updateCustomer, type CustomerInput } from "@/lib/crm"
import { labelize } from "@/lib/format"
import type { Party } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZSwitch } from "@/components/erp/rhf"
import { bdPhone, bin, count, isoDate, money, optEmail, optText, orEmpty, pick, text, tin, z } from "@/lib/validation"
import { Callout } from "@/components/erp/ui"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

type Mode = { kind: "create"; branchId?: string } | { kind: "lead"; inquiryId: string; leadName: string; branchId: string } | { kind: "edit"; customer: Party }

/** New customer, edit customer, or turn a lead into a customer: one form with contact, KYC and credit terms. */
export function CustomerDialog({ open, onOpenChange, mode, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; mode: Mode; onSaved?: (id: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {open && <CustomerForm mode={mode} onClose={() => onOpenChange(false)} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

const customerSchema = z
  .object({
    name: text("Registered name", 3, 120),
    branch_id: pick("Branch"),
    contact_person: optText("Contact person", 100),
    phone: bdPhone,
    email: optEmail,
    address: text("Address", 5, 300),
    bin_no: bin,
    tin_no: tin,
    irc_no: optText("IRC", 40),
    erc_no: optText("ERC", 40),
    trade_licence_no: optText("Trade licence no.", 60),
    trade_licence_expiry: orEmpty(isoDate("Trade licence expiry")),
    importer_class: z.enum(IMPORTER_CLASSES),
    bonded: z.boolean(),
    aeo_status: z.boolean(),
    credit_limit_bdt: money("Credit limit"),
    payment_terms_days: count("Payment terms", 0, 365),
    aging_stop_days: count("Stop at", 0, 730),
    tier: z.enum(["A", "B", "C"]),
    credit_risk_notes: optText("Credit risk notes", 500),
  })
  .refine((v) => v.aging_stop_days >= v.payment_terms_days, { path: ["aging_stop_days"], message: "Must be at least the payment terms" })
  .refine((v) => !v.trade_licence_no || !!v.trade_licence_expiry, { path: ["trade_licence_expiry"], message: "Give the licence expiry date" })
  .refine((v) => !v.trade_licence_expiry || !!v.trade_licence_no, { path: ["trade_licence_no"], message: "Give the licence number" }) satisfies z.ZodType<CustomerInput, unknown>

function CustomerForm({ mode, onClose, onSaved }: { mode: Mode; onClose: () => void; onSaved?: (id: string) => void }) {
  const run = useRun()
  const form = useZodForm(
    customerSchema,
    mode.kind === "edit" ? customerToInput(mode.customer) : mode.kind === "lead" ? emptyCustomer(mode.branchId, mode.leadName) : emptyCustomer(mode.branchId ?? reference.branches[0].id),
  )

  const save = async (f: CustomerInput) => {
    let id: string | null = mode.kind === "edit" ? mode.customer.id : null
    const ok = await run(
      (p) => {
        if (mode.kind === "edit") return updateCustomer(mode.customer.id, f, p)
        const r = createCustomer(f, p, mode.kind === "lead" ? mode.inquiryId : null)
        id = r.id
        return r.error
      },
      mode.kind === "edit" ? "Customer updated" : mode.kind === "lead" ? "Lead converted to customer" : "Customer created",
    )
    if (ok) {
      onClose()
      if (id) onSaved?.(id)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{mode.kind === "edit" ? `Edit ${mode.customer.code}` : mode.kind === "lead" ? `Create customer from lead “${mode.leadName}”` : "New customer"}</DialogTitle>
        <DialogDescription>
          {mode.kind === "lead"
            ? "The lead’s inquiry and quotations move to this customer, and the Credit & KYC gate is checked again."
            : "Contact, KYC and credit terms. The Credit & KYC gate checks BIN, TIN, trade licence, IRC/ERC and the credit limit before a job can open."}
        </DialogDescription>
      </DialogHeader>
      <ZForm form={form} onSubmit={save} className="grid gap-5">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Company & contact</legend>
          <ZInput name="name" label="Registered name" className="sm:col-span-2" placeholder="e.g. Shapla Consumer Goods Ltd" autoFocus />
          <ZSelect name="branch_id" label="Branch" options={reference.branches.map((b) => ({ value: b.id, label: b.name }))} />
          <ZInput name="contact_person" label="Contact person" placeholder="e.g. Mr. Rahim Uddin" />
          <ZInput name="phone" label="Phone" type="tel" placeholder="01711000111" />
          <ZInput name="email" label="Email" type="email" placeholder="accounts@company.com" />
          <ZInput name="address" label="Address" className="sm:col-span-2" placeholder="Street, area, city" />
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">KYC & registration</legend>
          <ZInput name="bin_no" label="BIN (VAT)" placeholder="000123456-0101" inputClassName="font-mono" />
          <ZInput name="tin_no" label="TIN" placeholder="12 digits" inputMode="numeric" inputClassName="font-mono" transform={(v) => v.replace(/\D/g, "").slice(0, 12)} />
          <ZInput name="irc_no" label="IRC (import)" inputClassName="font-mono" />
          <ZInput name="erc_no" label="ERC (export)" inputClassName="font-mono" />
          <ZInput name="trade_licence_no" label="Trade licence no." inputClassName="font-mono" />
          <ZInput name="trade_licence_expiry" label="Trade licence expiry" type="date" />
          <ZSelect name="importer_class" label="Importer class" options={IMPORTER_CLASSES.map((c) => ({ value: c, label: labelize(c) }))} />
          <div className="flex items-end gap-6 pb-1.5">
            <ZSwitch name="bonded" label="Bonded" />
            <ZSwitch name="aeo_status" label="AEO" />
          </div>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-4">
          <legend className="mb-2 text-sm font-semibold">Credit terms <span className="font-normal text-muted-foreground">· a limit of 0 blocks jobs at the credit gate</span></legend>
          <ZInput name="credit_limit_bdt" label="Credit limit (৳)" type="number" min={0} placeholder="e.g. 500000 (0 = no credit)" inputMode="numeric" className="sm:col-span-2" inputClassName="tabular" />
          <ZInput name="payment_terms_days" label="Payment terms (days)" type="number" min={0} placeholder="e.g. 30" inputMode="numeric" inputClassName="tabular" />
          <ZInput name="aging_stop_days" label="Stop at (days overdue)" type="number" min={0} placeholder="e.g. 60" inputMode="numeric" inputClassName="tabular" />
          <ZSelect name="tier" label="Tier" options={["A", "B", "C"].map((t) => ({ value: t, label: t }))} />
          <ZInput name="credit_risk_notes" label="Credit risk notes" className="sm:col-span-3" />
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>{mode.kind === "edit" ? "Save changes" : "Create customer"}</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}

const linkSchema = z.object({ customer_id: pick("A customer") })

/** Attach a lead to a customer who is already on file. */
export function LinkLeadDialog({ open, onOpenChange, inquiryId, leadName }: { open: boolean; onOpenChange: (o: boolean) => void; inquiryId: string; leadName: string }) {
  const db = useDB()
  const run = useRun()
  const customers = db.parties.filter((p) => p.type === "CUSTOMER").sort((a, b) => a.name.localeCompare(b.name))
  const form = useZodForm(linkSchema, { customer_id: "" })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link “{leadName}” to an existing customer</DialogTitle>
          <DialogDescription>Use this when the lead is a company already on file. Its inquiry and quotations move to that customer.</DialogDescription>
        </DialogHeader>
        <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => linkLeadToCustomer(inquiryId, v.customer_id, p), "Lead linked to customer")) onOpenChange(false) }}>
          <ZSelect name="customer_id" label="Customer" placeholder="Choose…" options={customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <ZSubmit>Link</ZSubmit>
          </DialogFooter>
        </ZForm>
      </DialogContent>
    </Dialog>
  )
}

/** Banner + buttons shown on an inquiry or quotation that still belongs to a lead. */
export function LeadBanner({ inquiryId, leadName: raw, branchId }: { inquiryId: string; leadName: string; branchId: string }) {
  const leadName = raw.replace(/\s*\(lead\)\s*$/i, "")
  const [create, setCreate] = useState(false)
  const [link, setLink] = useState(false)
  return (
    <div className="no-print mb-4">
      <Callout
        tone="warning"
        title={`“${leadName}” is a lead, not a customer yet`}
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setLink(true)}>Link to existing customer</Button>
            <Button size="sm" onClick={() => setCreate(true)}>Create customer</Button>
          </div>
        }
      >
        A quote can be sent, but it can’t be marked won or turned into a job until the lead has a customer account with KYC and credit terms.
      </Callout>
      <CustomerDialog open={create} onOpenChange={setCreate} mode={{ kind: "lead", inquiryId, leadName, branchId }} />
      <LinkLeadDialog open={link} onOpenChange={setLink} inquiryId={inquiryId} leadName={leadName} />
    </div>
  )
}
