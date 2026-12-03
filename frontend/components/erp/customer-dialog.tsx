"use client"

import { useState } from "react"
import { reference } from "@/lib/seed"
import { useDB } from "@/lib/store"
import { createCustomer, customerToInput, emptyCustomer, IMPORTER_CLASSES, linkLeadToCustomer, updateCustomer, type CustomerInput } from "@/lib/crm"
import { labelize } from "@/lib/format"
import type { Party } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Callout } from "@/components/erp/ui"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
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

function CustomerForm({ mode, onClose, onSaved }: { mode: Mode; onClose: () => void; onSaved?: (id: string) => void }) {
  const run = useRun()
  const [f, setF] = useState<CustomerInput>(() =>
    mode.kind === "edit" ? customerToInput(mode.customer) : mode.kind === "lead" ? emptyCustomer(mode.branchId, mode.leadName) : emptyCustomer(mode.branchId ?? reference.branches[0].id),
  )
  const set = <K extends keyof CustomerInput>(k: K, v: CustomerInput[K]) => setF((x) => ({ ...x, [k]: v }))
  const numIn = (k: "credit_limit_bdt" | "payment_terms_days" | "aging_stop_days") => (
    <Input type="number" min={0} inputMode="numeric" value={f[k]} onChange={(e) => set(k, Number(e.target.value))} className="tabular" />
  )

  const save = async () => {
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
      <form
        className="grid gap-5"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Company & contact</legend>
          <Fld label="Registered name" className="sm:col-span-2"><Input value={f.name} onChange={(e) => set("name", e.target.value)} required autoFocus /></Fld>
          <Fld label="Branch">
            <NativeSelect className="w-full" value={f.branch_id} onChange={(e) => set("branch_id", e.target.value)}>
              {reference.branches.map((b) => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
          <Fld label="Contact person"><Input value={f.contact_person} onChange={(e) => set("contact_person", e.target.value)} /></Fld>
          <Fld label="Phone"><Input type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+8801…" required /></Fld>
          <Fld label="Email"><Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></Fld>
          <Fld label="Address" className="sm:col-span-2"><Input value={f.address} onChange={(e) => set("address", e.target.value)} required /></Fld>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">KYC & registration</legend>
          <Fld label="BIN (VAT)" hint="000123456-0101"><Input value={f.bin_no} onChange={(e) => set("bin_no", e.target.value)} className="font-mono" /></Fld>
          <Fld label="TIN" hint="12 digits"><Input value={f.tin_no} onChange={(e) => set("tin_no", e.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" className="font-mono" /></Fld>
          <Fld label="IRC (import)"><Input value={f.irc_no} onChange={(e) => set("irc_no", e.target.value)} className="font-mono" /></Fld>
          <Fld label="ERC (export)"><Input value={f.erc_no} onChange={(e) => set("erc_no", e.target.value)} className="font-mono" /></Fld>
          <Fld label="Trade licence no."><Input value={f.trade_licence_no} onChange={(e) => set("trade_licence_no", e.target.value)} className="font-mono" /></Fld>
          <Fld label="Trade licence expiry"><Input type="date" value={f.trade_licence_expiry} onChange={(e) => set("trade_licence_expiry", e.target.value)} /></Fld>
          <Fld label="Importer class">
            <NativeSelect className="w-full" value={f.importer_class} onChange={(e) => set("importer_class", e.target.value as CustomerInput["importer_class"])}>
              {IMPORTER_CLASSES.map((c) => <NativeSelectOption key={c} value={c}>{labelize(c)}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
          <div className="flex items-end gap-6 pb-1.5 text-sm">
            <label className="flex items-center gap-2"><Switch checked={f.bonded} onCheckedChange={(v) => set("bonded", v)} /> Bonded</label>
            <label className="flex items-center gap-2"><Switch checked={f.aeo_status} onCheckedChange={(v) => set("aeo_status", v)} /> AEO</label>
          </div>
        </fieldset>

        <fieldset className="grid gap-3 sm:grid-cols-4">
          <legend className="mb-2 text-sm font-semibold">Credit terms <span className="font-normal text-muted-foreground">· a limit of 0 blocks jobs at the credit gate</span></legend>
          <Fld label="Credit limit (৳)" className="sm:col-span-2">{numIn("credit_limit_bdt")}</Fld>
          <Fld label="Payment terms (days)">{numIn("payment_terms_days")}</Fld>
          <Fld label="Stop at (days overdue)">{numIn("aging_stop_days")}</Fld>
          <Fld label="Tier">
            <NativeSelect className="w-full" value={f.tier} onChange={(e) => set("tier", e.target.value as CustomerInput["tier"])}>
              {(["A", "B", "C"] as const).map((t) => <NativeSelectOption key={t} value={t}>{t}</NativeSelectOption>)}
            </NativeSelect>
          </Fld>
          <Fld label="Credit risk notes" className="sm:col-span-3"><Input value={f.credit_risk_notes} onChange={(e) => set("credit_risk_notes", e.target.value)} /></Fld>
        </fieldset>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit">{mode.kind === "edit" ? "Save changes" : mode.kind === "lead" ? "Create customer" : "Create customer"}</Button>
        </DialogFooter>
      </form>
    </>
  )
}

/** Attach a lead to a customer who is already on file. */
export function LinkLeadDialog({ open, onOpenChange, inquiryId, leadName }: { open: boolean; onOpenChange: (o: boolean) => void; inquiryId: string; leadName: string }) {
  const db = useDB()
  const run = useRun()
  const customers = db.parties.filter((p) => p.type === "CUSTOMER").sort((a, b) => a.name.localeCompare(b.name))
  const [id, setId] = useState("")
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link “{leadName}” to an existing customer</DialogTitle>
          <DialogDescription>Use this when the lead is a company already on file. Its inquiry and quotations move to that customer.</DialogDescription>
        </DialogHeader>
        <Fld label="Customer">
          <NativeSelect className="w-full" value={id} onChange={(e) => setId(e.target.value)}>
            <NativeSelectOption value="">Choose…</NativeSelectOption>
            {customers.map((c) => <NativeSelectOption key={c.id} value={c.id}>{c.name} ({c.code})</NativeSelectOption>)}
          </NativeSelect>
        </Fld>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!id} onClick={async () => { if (await run((p) => linkLeadToCustomer(inquiryId, id, p), "Lead linked to customer")) onOpenChange(false) }}>Link</Button>
        </DialogFooter>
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
