"use client"

import { useState } from "react"
import { ShieldCheckIcon } from "lucide-react"
import { reference } from "@/lib/seed"
import { MODULES } from "@/lib/rbac"
import { Guard } from "@/components/erp/session"
import { PageHeader, Section, StatusBadge, Mono, Callout } from "@/components/erp/ui"
import { ROLES_ENFORCED } from "@/lib/access-mode"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"

export function RolesView() {
  return (
    <Guard cap="rbac.role.view">
      <Roles />
    </Guard>
  )
}

function Roles() {
  const roles = reference.roles
  const [sel, setSel] = useState(roles[0].id)
  const role = roles.find((r) => r.id === sel)!
  const groups = [...new Set(role.capabilities.map((c) => c.split(".")[0]))]
  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Roles & SoD matrix"
        description="Twenty roles (17 internal, 3 portal) with module-level access as given in SRS §3, the capability list behind each, field-level margin visibility (BOPLA), and the eight segregation-of-duties rules enforced server-side on every approval."
      />
      {!ROLES_ENFORCED && (
        <div className="mb-4">
          <Callout title="Reference only: not enforced in this frontend">
            The frontend runs with a single role, Super Admin, who can do everything. This matrix is the design for the backend, which will enforce it. To enforce it here instead, set ROLES_ENFORCED to true in lib/access-mode.ts.
          </Callout>
        </div>
      )}
      <Section title="Role × module access" contentClassName="px-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sticky left-0 bg-card pl-4">Role</TableHead>
                {MODULES.map((m) => <TableHead key={m.key} className="text-center" title={m.name}>{m.key} <span className="block text-[10px] font-normal">{m.short}</span></TableHead>)}
                <TableHead>Margin</TableHead>
                <TableHead className="pr-4">MFA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {roles.map((r) => (
                <TableRow key={r.id} className={cn("cursor-pointer", sel === r.id && "bg-primary/5")} onClick={() => setSel(r.id)}>
                  <TableCell className="sticky left-0 bg-card pl-4">
                    <span className="font-medium">{r.name}</span>
                    <span className="block text-[11px] text-muted-foreground">{r.class === "PORTAL" ? "Portal" : "Internal"} · {r.capabilities.length} capabilities</span>
                  </TableCell>
                  {MODULES.map((m) => {
                    const v = r.modules[m.key]
                    return <TableCell key={m.key} className={cn("text-center text-[11px]", v === "—" ? "text-muted-foreground/50" : "")}>{v}</TableCell>
                  })}
                  <TableCell className="text-xs">{r.margin_view}</TableCell>
                  <TableCell className="pr-4">{r.mfa_required ? <ShieldCheckIcon className="size-4 text-emerald-600" aria-label="MFA required" /> : <span className="text-xs text-muted-foreground">—</span>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Section>
      <div className="mt-4 grid gap-4">
        <Section title={`Capabilities · ${role.name}`} description="Select a role in the matrix to inspect it">
          <div className="space-y-3">
            {groups.map((g) => (
              <div key={g}>
                <div className="mb-1 text-xs font-semibold text-muted-foreground uppercase">{g}</div>
                <div className="flex flex-wrap gap-1">
                  {role.capabilities.filter((c) => c.startsWith(`${g}.`)).map((c) => <Mono key={c} className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{c}</Mono>)}
                </div>
              </div>
            ))}
            {!groups.length && <p className="text-sm text-muted-foreground">Portal-only role; data is limited to the party’s own records.</p>}
          </div>
        </Section>
        <Section title="Segregation of duties" description="Maker and checker must be different people" contentClassName="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Rule</TableHead>
                <TableHead>Maker</TableHead>
                <TableHead className="pr-4">Checker</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reference.sod_rules.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-4 align-top"><StatusBadge value={s.id} tone="violet" label={s.id} /></TableCell>
                  <TableCell className="align-top text-xs">{s.maker}</TableCell>
                  <TableCell className="pr-4 align-top text-xs">{s.checker}<span className="block text-muted-foreground">{s.guard}</span></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      </div>
    </>
  )
}
