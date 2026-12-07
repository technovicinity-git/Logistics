"use client"

/* Administration → Settings → My profile: the signed-in user's own account. */
import Link from "next/link"
import { KeyRoundIcon, LaptopIcon, MailIcon, ShieldCheckIcon, UserIcon } from "lucide-react"
import { useDB, usePrefs, setPrefs } from "@/lib/store"
import { useIndex } from "@/lib/lookups"
import { configFor } from "@/lib/page-perms"
import { leaveBalance } from "@/lib/hrm"
import { changeMyPassword, updateMyProfile } from "@/lib/profile"
import { fmtDate, fmtDateTime, initials, labelize, relative } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { useSession } from "@/components/erp/session"
import { KV, Money, Mono, Section, StatusBadge, Callout } from "@/components/erp/ui"
import { useZodForm, ZForm, ZInput, ZSubmit } from "@/components/erp/rhf"
import { text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { ThemeToggle } from "@/components/erp/theme-toggle"

export function ProfilePanel() {
  const db = useDB()
  const ix = useIndex()
  const { perms } = useSession()
  const me = db.users.find((u) => u.id === perms?.user.id)
  if (!perms || !me) return <Callout tone="warning" title="Account not found">Your account isn’t in this browser’s data. Reset the demo data on the Data tab.</Callout>
  const emp = db.employees.find((e) => e.user_id === me.id)
  const custom = configFor(db, me.id)
  const activity = db.audit_events.filter((e) => e.actor_id === me.id).slice(0, 10)
  const year = new Date().getFullYear().toString()

  return (
    <>
      <section className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border bg-card p-5">
        <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-semibold text-primary-foreground">{initials(me.name)}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{me.name}</h2>
          <p className="text-sm text-muted-foreground">{me.title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <StatusBadge value="ROLE" tone="blue" label={perms.role.name} />
            <StatusBadge value={me.status} />
            {me.mfa_enabled && <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-800"><ShieldCheckIcon className="size-3" /> MFA on</span>}
            <span className="inline-flex items-center gap-1 text-muted-foreground"><MailIcon className="size-3" /> {me.email}</span>
          </div>
        </div>
        <div className="text-right text-xs text-muted-foreground">
          <div>Last sign-in {me.last_login_at ? relative(me.last_login_at) : "—"}</div>
          <div>Account since {fmtDate(me.valid_from)}</div>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <DetailsForm key={`${me.name}|${me.title}`} name={me.name} title={me.title} />
          <PasswordForm />
          <Section title="Display" description="Saved in this browser for you.">
            <PrefsRow />
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Access" description="What your account can reach. Your role, branches and permissions are changed by an administrator.">
            <KV
              cols={2}
              items={[
                ["Role", perms.role.name],
                ["Page permissions", custom ? `Custom · ${Object.keys(custom.pages).length} page(s)` : perms.role.id === "super_admin" ? "Full (Super Admin)" : "Role default"],
                ["Branches", me.branch_ids.map((b) => ix.branch.get(b)?.name).filter(Boolean).join(", ") || "—"],
                ["Ports", me.port_codes.join(", ") || "—"],
                ["Service lines", me.service_lines.map(labelize).join(", ") || "—"],
                ["Approval ceiling", me.max_approval_amount_bdt ? <Money key="c" value={me.max_approval_amount_bdt} short /> : "—"],
              ]}
            />
          </Section>

          {emp ? (
            <Section title="Employment" description="From your HR record." action={<Button size="sm" variant="outline" nativeButton={false} render={<Link href="/hr/leaves" />}>Leaves</Button>}>
              <KV
                cols={2}
                items={[
                  ["Employee no.", <Mono key="e">{emp.emp_no}</Mono>],
                  ["Department", emp.department],
                  ["Designation", emp.designation],
                  ["Joined", fmtDate(emp.join_date)],
                ]}
              />
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {leaveBalance(db, emp.id, year).filter((b) => b.days != null).map((b) => (
                  <div key={b.type} className="rounded-lg border p-2.5">
                    <div className="text-[11px] text-muted-foreground">{b.label}</div>
                    <div className="text-base font-semibold tabular">{b.left}<span className="text-xs font-normal text-muted-foreground"> / {b.days} left</span></div>
                  </div>
                ))}
              </div>
              <MyHrItems employeeId={emp.id} />
            </Section>
          ) : (
            <Section title="Employment"><p className="text-sm text-muted-foreground">Your account isn’t linked to an HR record.</p></Section>
          )}

          <Section title="Recent activity" description="Your last actions in the audit log.">
            {activity.length ? (
              <ul className="divide-y text-sm">
                {activity.map((e) => (
                  <li key={e.id} className="flex items-baseline gap-2 py-1.5">
                    <Mono className="shrink-0 text-[11px] text-muted-foreground">{e.action}</Mono>
                    <span className="min-w-0 truncate">{e.entity_ref}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground" title={fmtDateTime(e.at)}>{relative(e.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No activity yet.</p>
            )}
          </Section>
        </div>
      </div>
    </>
  )
}

function MyHrItems({ employeeId }: { employeeId: string }) {
  const db = useDB()
  const assets = db.hr_assets.filter((a) => a.assigned_to === employeeId && a.status === "ASSIGNED")
  const pending = [
    ["leave", db.hr_leaves.filter((x) => x.employee_id === employeeId && x.status === "PENDING").length, "/hr/leaves"],
    ["overtime", db.hr_overtime.filter((x) => x.employee_id === employeeId && x.status === "PENDING").length, "/hr/overtime"],
    ["expense claim", db.hr_expenses.filter((x) => x.employee_id === employeeId && x.status === "PENDING").length, "/hr/expenses"],
    ["loan / advance", db.hr_loans.filter((x) => x.employee_id === employeeId && x.status === "PENDING").length, "/hr/loans"],
  ] as const
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium"><LaptopIcon className="size-3.5" /> Assets with me</div>
        {assets.length ? <ul className="space-y-0.5 text-sm">{assets.map((a) => <li key={a.id}><Mono className="text-xs">{a.tag}</Mono> {a.name}</li>)}</ul> : <p className="text-sm text-muted-foreground">None</p>}
      </div>
      <div>
        <div className="mb-1 flex items-center gap-1.5 text-xs font-medium"><UserIcon className="size-3.5" /> Pending requests</div>
        <ul className="space-y-0.5 text-sm">
          {pending.map(([k, n, href]) => (
            <li key={k}>{n ? <Link href={href} className="text-primary hover:underline">{n} {k}{n > 1 ? "s" : ""}</Link> : <span className="text-muted-foreground">No {k}</span>}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

const detailsSchema = z.object({ name: text("Full name", 3, 80), title: text("Job title", 2, 80) })

function DetailsForm({ name, title }: { name: string; title: string }) {
  const run = useRun()
  const form = useZodForm(detailsSchema, { name, title })
  return (
    <Section title="Personal details" description="Your email and role are managed by an administrator.">
      <ZForm form={form} className="grid gap-3 sm:grid-cols-2" onSubmit={(v) => run((p) => updateMyProfile(v, p), "Profile updated")}>
        <ZInput name="name" label="Full name" placeholder="e.g. Arif Hossain" />
        <ZInput name="title" label="Job title" placeholder="e.g. Head of IT & Systems" />
        <div className="sm:col-span-2"><ZSubmit>Save details</ZSubmit></div>
      </ZForm>
    </Section>
  )
}

const pwSchema = z
  .object({
    current: z.string().min(1, "Enter your current password"),
    next: z.string().min(8, "At least 8 characters").max(128, "At most 128 characters").regex(/[A-Z]/, "Add an upper-case letter").regex(/[a-z]/, "Add a lower-case letter").regex(/\d/, "Add a number"),
    confirm: z.string().min(1, "Repeat the new password"),
  })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "Doesn’t match the new password" })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "Must differ from the current password" })

function PasswordForm() {
  const run = useRun()
  const form = useZodForm(pwSchema, { current: "", next: "", confirm: "" })
  return (
    <Section title="Change password" description="At least 8 characters with upper- and lower-case letters and a number.">
      <ZForm form={form} className="grid gap-3 sm:grid-cols-3" onSubmit={async (v) => { if (await run((p) => changeMyPassword(v.current, v.next, p), "Password changed")) form.reset() }}>
        <ZInput name="current" label="Current password" type="password" autoComplete="current-password" placeholder="••••••••" />
        <ZInput name="next" label="New password" type="password" autoComplete="new-password" placeholder="••••••••" />
        <ZInput name="confirm" label="Repeat new password" type="password" autoComplete="new-password" placeholder="••••••••" />
        <div className="flex items-center gap-2 sm:col-span-3">
          <ZSubmit><KeyRoundIcon /> Change password</ZSubmit>
          <span className="text-xs text-muted-foreground">Demo: the change is checked and logged; the backend will store it.</span>
        </div>
      </ZForm>
    </Section>
  )
}

function PrefsRow() {
  const prefs = usePrefs()
  return (
    <div className="flex flex-wrap items-center gap-6 text-sm">
      <div className="grid gap-1.5">
        <span className="text-xs font-medium">Number format</span>
        <div className="flex gap-1">
          <Button size="sm" variant={prefs.numberMode === "lakh" ? "default" : "outline"} onClick={() => setPrefs({ numberMode: "lakh" })}>Lakh / Crore</Button>
          <Button size="sm" variant={prefs.numberMode === "intl" ? "default" : "outline"} onClick={() => setPrefs({ numberMode: "intl" })}>International</Button>
        </div>
      </div>
      <div className="grid gap-1.5">
        <span className="text-xs font-medium">Theme</span>
        <ThemeToggle />
      </div>
    </div>
  )
}
