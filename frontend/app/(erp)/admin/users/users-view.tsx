"use client"

import { useState } from "react"
import { BanIcon, CheckIcon, PencilIcon, ShieldCheckIcon, Trash2Icon, UserPlusIcon } from "lucide-react"
import { DeleteUserDialog, UserDialog } from "@/components/erp/user-dialog"
import { useDB, nowISO } from "@/lib/store"
import { reference } from "@/lib/seed"
import { useIndex } from "@/lib/lookups"
import { roleById } from "@/lib/rbac"
import { revokeDelegation, setUserStatus } from "@/lib/admin"
import { fmtDate, fmtDateTime, labelize, relative } from "@/lib/format"
import type { User } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Stat, Money } from "@/components/erp/ui"
import { DataTable, opts, type Column } from "@/components/erp/data-table"
import { useRun } from "@/components/erp/actions"
import { Button } from "@/components/ui/button"

export function UsersView() {
  return (
    <Guard cap="rbac.role.view">
      <Users />
    </Guard>
  )
}

function Users() {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { can, perms } = useSession()
  const users = db.users
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [deleting, setDeleting] = useState<User | null>(null)
  const now = nowISO()
  const columns: Column<User>[] = [
    { key: "name", header: "User", cell: (r) => <><span className="font-medium">{r.name}</span><span className="block text-[11px] text-muted-foreground">{r.email}</span></>, value: (r) => r.name },
    { key: "role", header: "Role", cell: (r) => <>{roleById(r.role_id)?.name}<span className="block text-[11px] text-muted-foreground">{r.title}</span></>, value: (r) => roleById(r.role_id)?.name },
    { key: "scope", header: "Scope (ABAC)", cell: (r) => <span className="text-xs">{r.branch_ids.map((b) => ix.branch.get(b)?.code).join(", ") || "—"}{r.port_codes.length ? ` · ${r.port_codes.join(", ")}` : ""}{r.party_id ? ` · ${ix.party.get(r.party_id)?.name}` : ""}<span className="block text-[11px] text-muted-foreground">{r.service_lines.map(labelize).join(", ")}</span></span> },
    { key: "lim", header: "Approval ceiling", align: "right", cell: (r) => (r.max_approval_amount_bdt ? <Money value={r.max_approval_amount_bdt} short /> : <span className="text-muted-foreground">—</span>), value: (r) => r.max_approval_amount_bdt },
    { key: "mfa", header: "MFA", cell: (r) => (r.mfa_enabled ? <ShieldCheckIcon className="size-4 text-emerald-600" aria-label="Enabled" /> : <span className="text-xs text-red-700">Off</span>), value: (r) => String(r.mfa_enabled) },
    { key: "valid", header: "Valid until", cell: (r) => (r.valid_until ? fmtDate(r.valid_until) : <span className="text-muted-foreground">Open</span>), value: (r) => r.valid_until },
    { key: "login", header: "Last login", cell: (r) => <span className="text-xs">{r.last_login_at ? relative(r.last_login_at) : <span className="text-muted-foreground">Never</span>}</span>, value: (r) => r.last_login_at },
    { key: "st", header: "Status", cell: (r) => <StatusBadge value={r.status} />, value: (r) => r.status },
    {
      key: "act",
      header: "",
      noExport: true,
      cell: (r) =>
        can("rbac.user.create") ? (
          <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            <Button size="xs" variant="ghost" onClick={() => setEditing(r)}><PencilIcon /> Edit</Button>
            {r.id !== perms?.user.id &&
              (r.status === "ACTIVE" ? (
                <Button size="xs" variant="ghost" onClick={() => run((p) => setUserStatus(r.id, "DISABLED", p), `${r.name} disabled · sessions revoked`)}><BanIcon /> Disable</Button>
              ) : (
                <Button size="xs" variant="ghost" onClick={() => run((p) => setUserStatus(r.id, "ACTIVE", p), `${r.name} enabled`)}><CheckIcon /> Enable</Button>
              ))}
            {r.id !== perms?.user.id && (
              <Button size="xs" variant="ghost" className="text-destructive" aria-label={`Delete ${r.name}`} onClick={() => setDeleting(r)}><Trash2Icon /></Button>
            )}
          </span>
        ) : null,
    },
  ]
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Users & scopes"
        actions={can("rbac.user.create") ? <Button onClick={() => setCreating(true)}><UserPlusIcon /> New user</Button> : undefined}
        description="Each account combines a role (RBAC) with attribute scopes: branches, ports, service lines, warehouses or the portal party (ABAC), plus a personal approval ceiling. Temporary delegations are time-boxed and audited; disabling a user revokes every session at once."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Accounts" value={users.length} hint={`${users.filter((u) => u.account_class === "PORTAL").length} portal`} />
        <Stat label="Active" value={users.filter((u) => u.status === "ACTIVE").length} />
        <Stat label="MFA enrolled" value={`${users.filter((u) => u.mfa_enabled).length}/${users.length}`} tone={users.some((u) => !u.mfa_enabled && roleById(u.role_id)?.mfa_required) ? "critical" : "good"} />
        <Stat label="Active delegations" value={db.delegations.filter((d) => d.status === "ACTIVE" && d.valid_until > now).length} />
      </div>
      <Section title="Delegations" description="Approval authority lent for a fixed window" className="mb-4">
        <ul className="divide-y text-sm">
          {db.delegations.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 py-2">
              <StatusBadge value={d.status} />
              <span><b className="font-medium">{ix.user.get(d.delegator_id)?.name}</b> → <b className="font-medium">{ix.user.get(d.delegate_id)?.name}</b></span>
              <span className="text-xs text-muted-foreground">{d.scope} · {fmtDateTime(d.valid_from)} – {fmtDateTime(d.valid_until)} · {d.reason}</span>
              {d.status === "ACTIVE" && can("rbac.role.assign") && <Button size="xs" variant="outline" className="ml-auto" onClick={() => run((p) => revokeDelegation(d.id, p), "Delegation revoked")}>Revoke</Button>}
            </li>
          ))}
        </ul>
      </Section>
      <DataTable
        rows={users}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => `${r.name} ${r.email} ${r.title}`}
        filters={[
          { key: "r", label: "Role", options: opts(users.map((u) => u.role_id), (v) => roleById(v)?.name ?? v), get: (r) => r.role_id },
          { key: "b", label: "Branch", options: reference.branches.map((b) => ({ value: b.id, label: b.name })), get: (r) => (r.branch_ids.length === 1 ? r.branch_ids[0] : r.branch_ids.join(",")) },
          { key: "s", label: "Status", options: opts(users.map((u) => u.status), labelize), get: (r) => r.status },
        ]}
        exportName="users"
      />
      <UserDialog open={creating || !!editing} onOpenChange={(o) => { if (!o) { setCreating(false); setEditing(null) } }} user={editing} />
      <DeleteUserDialog user={deleting} onClose={() => setDeleting(null)} />
    </>
  )
}
