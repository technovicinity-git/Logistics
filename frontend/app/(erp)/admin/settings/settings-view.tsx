"use client"

import { Suspense } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { DatabaseIcon, RotateCcwIcon } from "lucide-react"
import { useDB, usePrefs, setPrefs, resetDemoData } from "@/lib/store"
import { companyOf, DEFAULT_COMPANY, saveCompanySettings, type CompanySettings } from "@/lib/settings"
import { fmtDateTime } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { useSession } from "@/components/erp/session"
import { Skeleton } from "@/components/ui/skeleton"
import { Callout, PageHeader, Section, Stat } from "@/components/erp/ui"
import { useZodForm, ZForm, ZInput, ZSelect, ZTextarea } from "@/components/erp/rhf"
import { HrmSettingsPanel, SaveBar } from "@/components/erp/settings/hrm-settings"
import { bin, count, email, optText, text, tin, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/erp/theme-toggle"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { UsersView } from "../users/users-view"
import { PermissionsView } from "../permissions/permissions-view"
import { ProfilePanel } from "@/components/erp/settings/profile-panel"

/** Everyone signed in can open their own profile here; the other tabs need administrator access. */
export function SettingsView() {
  const { loading, perms } = useSession()
  if (loading || !perms) return <Skeleton className="h-64 w-full" />
  return (
    <Suspense>
      <Settings />
    </Suspense>
  )
}

const TABS = [
  ["profile", "My profile"],
  ["company", "Company profile"],
  ["system", "System preferences"],
  ["users", "Users & scopes"],
  ["permissions", "Permissions"],
  ["hrm", "HRM"],
  ["data", "Data"],
] as const

function Settings() {
  const router = useRouter()
  const { has, canPage } = useSession()
  const admin = (has("rbac.role.view") || has("hr.view")) && canPage("/admin/settings", "view")
  const tabs = admin ? TABS : TABS.filter(([k]) => k === "profile")
  const raw = useSearchParams().get("tab")
  const tab = tabs.some(([k]) => k === raw) ? raw! : "profile"
  return (
    <>
      <PageHeader
        eyebrow={admin ? "Administration" : "Account"}
        title={admin ? "Settings" : "My profile"}
        description={admin ? "Your own profile, and everything that configures the system in one place: the company profile printed on quotes and invoices, system preferences, user accounts and page permissions, HRM rules, and the demo data." : "Your account, access and activity."}
      />
      <Tabs value={tab} onValueChange={(v) => router.replace(`/admin/settings?tab=${v}`, { scroll: false })}>
        {tabs.length > 1 && (
          <TabsList className="mb-5 flex-wrap">
            {tabs.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}
          </TabsList>
        )}
        <TabsContent value="profile"><ProfilePanel /></TabsContent>
        <TabsContent value="company"><CompanyTab /></TabsContent>
        <TabsContent value="system"><SystemTab /></TabsContent>
        <TabsContent value="users"><UsersView /></TabsContent>
        <TabsContent value="permissions"><PermissionsView /></TabsContent>
        <TabsContent value="hrm"><HrmSettingsPanel /></TabsContent>
        <TabsContent value="data"><DataTab /></TabsContent>
      </Tabs>
    </>
  )
}

/* ---------------- company profile ---------------- */

const companySchema = z.object({
  name: text("Trading name", 2, 120),
  legal_name: text("Legal name", 2, 160),
  bin,
  tin,
  address: text("Address", 5, 300),
  phone: z.string().trim().regex(/^\+?[0-9 -]{7,20}$/, "Enter a phone number"),
  email,
  website: z.union([z.literal(""), z.string().trim().url("Enter a full web address, e.g. https://…")]),
  invoice_footer: optText("Invoice footer", 400),
})

function CompanyTab() {
  const db = useDB()
  const run = useRun()
  const pick = (c: CompanySettings) => ({ name: c.name, legal_name: c.legal_name, bin: c.bin, tin: c.tin, address: c.address, phone: c.phone, email: c.email, website: c.website, invoice_footer: c.invoice_footer })
  const form = useZodForm(companySchema, pick(companyOf(db)))
  return (
    <Section title="Company profile" description="Printed on quotations, Mushak 6.3 invoices and letters. BIN and TIN are the company’s VAT and tax registrations.">
      <ZForm form={form} className="grid gap-4 sm:grid-cols-2" onSubmit={(v) => run((p) => saveCompanySettings(v, p), "Company profile saved")}>
        <ZInput name="name" label="Trading name" placeholder="e.g. Logistics ERP" />
        <ZInput name="legal_name" label="Legal name" placeholder="e.g. Logistics ERP Bangladesh Ltd" />
        <ZInput name="bin" label="BIN (VAT)" placeholder="000123456-0101" inputClassName="font-mono" />
        <ZInput name="tin" label="TIN" placeholder="12 digits" inputClassName="font-mono" transform={(x) => x.replace(/\D/g, "").slice(0, 12)} />
        <ZInput name="address" label="Registered address" className="sm:col-span-2" placeholder="House, road, area, city" />
        <ZInput name="phone" label="Phone" type="tel" placeholder="+8801711000100" />
        <ZInput name="email" label="Email" type="email" placeholder="info@company.com" />
        <ZInput name="website" label="Website" placeholder="https://…" />
        <div />
        <ZTextarea name="invoice_footer" label="Invoice footer" className="sm:col-span-2" placeholder="Bank details, payment terms…" />
        <SaveBar onReset={() => form.reset(pick(DEFAULT_COMPANY))} />
      </ZForm>
    </Section>
  )
}

/* ---------------- system preferences ---------------- */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const systemSchema = z.object({
  fiscal_year_start_month: z.string().regex(/^(?:[1-9]|1[0-2])$/, "Pick a month"),
  quote_validity_days: count("Quote validity", 1, 180),
  invoice_due_days: count("Invoice due", 0, 180),
  session_timeout_min: count("Session timeout", 5, 480),
})

function SystemTab() {
  const db = useDB()
  const run = useRun()
  const prefs = usePrefs()
  const c = companyOf(db)
  const form = useZodForm(systemSchema, { fiscal_year_start_month: String(c.fiscal_year_start_month), quote_validity_days: c.quote_validity_days, invoice_due_days: c.invoice_due_days, session_timeout_min: c.session_timeout_min })
  return (
    <div className="grid gap-4">
      <Section title="Business rules" description="Defaults used across CRM, finance and security.">
        <ZForm form={form} className="grid gap-4 sm:grid-cols-4" onSubmit={(v) => run((p) => saveCompanySettings({ ...v, fiscal_year_start_month: Number(v.fiscal_year_start_month) }, p), "Preferences saved")}>
          <ZSelect name="fiscal_year_start_month" label="Fiscal year starts" options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} hint="Bangladesh: July" />
          <ZInput name="quote_validity_days" label="Quotation valid for (days)" type="number" min={1} placeholder="15" />
          <ZInput name="invoice_due_days" label="Invoice due after (days)" type="number" min={0} placeholder="30" />
          <ZInput name="session_timeout_min" label="Sign out after idle (min)" type="number" min={5} placeholder="30" />
          <SaveBar onReset={() => form.reset({ fiscal_year_start_month: String(DEFAULT_COMPANY.fiscal_year_start_month), quote_validity_days: DEFAULT_COMPANY.quote_validity_days, invoice_due_days: DEFAULT_COMPANY.invoice_due_days, session_timeout_min: DEFAULT_COMPANY.session_timeout_min })} />
        </ZForm>
      </Section>
      <Section title="Display" description="Saved in this browser for you.">
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div className="grid gap-1.5">
            <span className="text-xs font-medium">Number format</span>
            <div className="flex gap-1">
              <Button size="sm" variant={prefs.numberMode === "lakh" ? "default" : "outline"} onClick={() => setPrefs({ numberMode: "lakh" })}>Lakh / Crore (12,34,567)</Button>
              <Button size="sm" variant={prefs.numberMode === "intl" ? "default" : "outline"} onClick={() => setPrefs({ numberMode: "intl" })}>International (1,234,567)</Button>
            </div>
          </div>
          <div className="grid gap-1.5">
            <span className="text-xs font-medium">Theme</span>
            <ThemeToggle />
          </div>
        </div>
      </Section>
    </div>
  )
}

/* ---------------- data ---------------- */

function DataTab() {
  const db = useDB()
  const last = db.audit_events[0]
  const records = Object.values(db).reduce((t: number, v) => t + (Array.isArray(v) ? v.length : 0), 0)
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Records" value={records.toLocaleString("en-IN")} icon={<DatabaseIcon className="size-4" />} />
        <Stat label="Jobs" value={db.jobs.length} />
        <Stat label="Audit events" value={db.audit_events.length} />
        <Stat label="Last change" value={last ? fmtDateTime(last.at) : "—"} />
      </div>
      <Section title="Demo data" description="This demo keeps all data in your browser (localStorage). The real system will use the backend database.">
        <Callout
          tone="warning"
          title="Reset demo data"
          action={
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                if (window.confirm("Reset all demo data to the original sample? Every change made in this browser will be lost.")) resetDemoData()
              }}
            >
              <RotateCcwIcon /> Reset
            </Button>
          }
        >
          Puts every record back to the generated sample data. Users, permissions, settings, jobs and HR records you changed in this browser are discarded.
        </Callout>
      </Section>
    </div>
  )
}
