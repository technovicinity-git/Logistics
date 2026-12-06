"use client"

/* Create / edit a user account (role + ABAC scopes) and confirm deletion. */
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { createUser, deleteUser, updateUser, userReferences, userToInput, type UserInput } from "@/lib/admin"
import { labelize } from "@/lib/format"
import type { ServiceLine, User } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZCheckGroup, ZForm, ZInput, ZSelect, ZSubmit, ZSwitch } from "@/components/erp/rhf"
import { Callout } from "@/components/erp/ui"
import { email, futureDate, money, orEmpty, pick, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const SERVICE_LINES = ["FREIGHT", "CNF", "TRANSPORT", "WAREHOUSING", "BONDED_WAREHOUSING"] as const satisfies readonly ServiceLine[]
const PORTAL_PARTY: Record<string, string[]> = { portal_customer: ["CUSTOMER"], portal_agent: ["OVERSEAS_AGENT"], portal_vendor: ["TRUCK_VENDOR"] }

const userSchema = z
  .object({
    name: text("Full name", 3, 80),
    email,
    title: text("Job title", 2, 80),
    role_id: pick("Role"),
    branch_ids: z.array(z.string()),
    port_codes: z.array(z.string()),
    service_lines: z.array(z.enum(SERVICE_LINES)),
    warehouse_ids: z.array(z.string()),
    party_id: z.string(),
    max_approval_amount_bdt: money("Approval ceiling"),
    mfa_enabled: z.boolean(),
    valid_until: orEmpty(futureDate("Valid until")),
  })
  .superRefine((v, ctx) => {
    const portal = v.role_id.startsWith("portal_")
    const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
    if (portal && !v.party_id) add("party_id", "Link the portal account to its company")
    if (!portal && v.branch_ids.length === 0) add("branch_ids", "Pick at least one branch")
    if (!portal && v.service_lines.length === 0) add("service_lines", "Pick at least one service line")
    if (reference.roles.find((r) => r.id === v.role_id)?.mfa_required && !v.mfa_enabled) add("mfa_enabled", "This role requires MFA")
  })

type FormIn = z.input<typeof userSchema>

const toForm = (u: UserInput): FormIn => ({ ...u, party_id: u.party_id ?? "", valid_until: u.valid_until?.slice(0, 10) ?? "" })
const blank: FormIn = {
  name: "", email: "", title: "", role_id: "", branch_ids: [reference.branches[0]?.id ?? ""], port_codes: [], service_lines: [...SERVICE_LINES],
  warehouse_ids: [], party_id: "", max_approval_amount_bdt: Number.NaN, mfa_enabled: true, valid_until: "",
}

export function UserDialog({ open, onOpenChange, user }: { open: boolean; onOpenChange: (o: boolean) => void; user: User | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <UserForm key={user?.id ?? "new"} user={user} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function UserForm({ user, onClose }: { user: User | null; onClose: () => void }) {
  const db = useDB()
  const run = useRun()
  const form = useZodForm(userSchema, user ? toForm(userToInput(user)) : blank)
  const roleId = form.watch("role_id")
  const portal = roleId.startsWith("portal_")
  const parties = db.parties.filter((p) => (PORTAL_PARTY[roleId] ?? []).includes(p.type)).sort((a, b) => a.name.localeCompare(b.name))

  const save = async (v: z.output<typeof userSchema>) => {
    const input: UserInput = {
      ...v,
      branch_ids: portal ? [] : v.branch_ids,
      port_codes: portal ? [] : v.port_codes,
      warehouse_ids: portal ? [] : v.warehouse_ids,
      party_id: portal ? v.party_id : null,
      valid_until: v.valid_until ? `${v.valid_until}T23:59:59.000Z` : null,
    }
    const ok = await run((p) => (user ? updateUser(user.id, input, p) : createUser(input, p).error), user ? `${v.name} updated` : `${v.name} created`)
    if (ok) onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{user ? `Edit ${user.name}` : "New user"}</DialogTitle>
        <DialogDescription>
          Role (what they can do) plus scopes (where: branches, ports, service lines, or their company for portal accounts) and a personal approval ceiling.
        </DialogDescription>
      </DialogHeader>
      <ZForm form={form} onSubmit={save} className="grid gap-4">
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <ZInput name="name" label="Full name" autoFocus />
          <ZInput name="email" label="Work email" type="email" placeholder="name@company.com" />
          <ZInput name="title" label="Job title" placeholder="e.g. Operations Officer" />
          <ZSelect name="role_id" label="Role" placeholder="Choose…" options={reference.roles.map((r) => ({ value: r.id, label: r.name }))} />
        </fieldset>

        {portal ? (
          <ZSelect name="party_id" label="Company (portal account)" placeholder="Choose…" options={parties.map((p) => ({ value: p.id, label: `${p.name} (${p.code})` }))} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-3">
            <ZCheckGroup name="branch_ids" label="Branches" options={reference.branches.map((b) => ({ value: b.id, label: b.name }))} />
            <ZCheckGroup name="port_codes" label="Ports" options={reference.ports.map((p) => ({ value: p.code, label: `${p.short} (${p.code})` }))} />
            <ZCheckGroup name="service_lines" label="Service lines" options={SERVICE_LINES.map((s) => ({ value: s, label: labelize(s) }))} />
            {db.warehouses.length > 0 && (
              <ZCheckGroup name="warehouse_ids" label="Warehouses (optional)" className="sm:col-span-3 sm:grid-cols-2" options={db.warehouses.map((w) => ({ value: w.id, label: w.name }))} />
            )}
          </div>
        )}

        <fieldset className="grid gap-3 sm:grid-cols-3">
          <ZInput name="max_approval_amount_bdt" label="Approval ceiling (৳)" type="number" min={0} inputClassName="tabular" placeholder="e.g. 500000" hint="0 = can’t approve payments" />
          <ZInput name="valid_until" label="Valid until (optional)" type="date" hint="Leave empty for no end date" />
          <div className="flex items-end pb-1.5">
            <ZSwitch name="mfa_enabled" label="MFA (authenticator) on" />
          </div>
        </fieldset>

        {!user && (
          <p className="text-xs text-muted-foreground">
            Demo note: the account is saved in this browser. Signing in as it needs the backend user store; until then, use the persona switcher.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>{user ? "Save changes" : "Create user"}</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}

/** Delete confirmation. Accounts with history can't be deleted, only disabled. */
export function DeleteUserDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const run = useRun()
  const refs = user ? userReferences(user.id) : null
  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {user && refs && (
          <>
            <DialogHeader>
              <DialogTitle>Delete {user.name}?</DialogTitle>
              <DialogDescription>{user.email}</DialogDescription>
            </DialogHeader>
            {refs.total > 0 ? (
              <Callout tone="warning" title="This account has history">
                {user.name} appears in {refs.total} record(s): {refs.audit} audit event(s) and {refs.elsewhere} other reference(s) such as documents, approvals or jobs. Deleting would break that trail, so disable the account instead.
              </Callout>
            ) : (
              <p className="text-sm">The account has no activity yet, so it can be removed completely. This can’t be undone.</p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              {refs.total === 0 && (
                <Button variant="destructive" onClick={async () => { if (await run((p) => deleteUser(user.id, p), `${user.name} deleted`)) onClose() }}>
                  Delete user
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
