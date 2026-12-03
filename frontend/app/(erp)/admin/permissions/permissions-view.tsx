"use client"

import { useMemo, useState } from "react"
import { CopyIcon, RotateCcwIcon, SaveIcon, SearchIcon, ShieldCheckIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { roleById } from "@/lib/rbac"
import { configFor, FULL, PAGE_ACTIONS, resetPagePermissions, savePagePermissions } from "@/lib/page-perms"
import { fmtDateTime } from "@/lib/format"
import type { PageAction, User } from "@/lib/types"
import { Guard, useSession } from "@/components/erp/session"
import { NAV } from "@/components/erp/nav"
import { PageHeader, Section, StatusBadge, Callout } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { useIndex } from "@/lib/lookups"
import { useZodForm, ZForm, ZSubmit } from "@/components/erp/rhf"
import { z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { cn } from "@/lib/utils"

export function PermissionsView() {
  return (
    <Guard cap="rbac.role.view">
      <Permissions />
    </Guard>
  )
}

type Matrix = Record<string, PageAction[]>
const ALL_PAGES = NAV.flatMap((g) => g.items.map((i) => i.href))
const fullMatrix = (): Matrix => Object.fromEntries(ALL_PAGES.map((h) => [h, [...FULL]]))

function Permissions() {
  const db = useDB()
  const { perms } = useSession()
  const [q, setQ] = useState("")
  const users = useMemo(() => db.users.filter((u) => u.account_class === "INTERNAL").sort((a, b) => a.demo_order - b.demo_order), [db.users])
  const [selId, setSelId] = useState<string | null>(null)
  const sel = users.find((u) => u.id === selId) ?? users.find((u) => u.id !== perms?.user.id && u.role_id !== "super_admin") ?? users[0]
  const shown = users.filter((u) => !q || `${u.name} ${u.email} ${roleById(u.role_id)?.name}`.toLowerCase().includes(q.toLowerCase()))

  return (
    <>
      <PageHeader
        eyebrow="Administration"
        title="Permissions"
        description="Give each user access page by page. Tick what they may do on every page: View, Create, Update, Delete, Approve and Export. A page without View is hidden from their menu; a page with View only is read-only. Users you haven't customised keep their role's access; Super Admins always have everything."
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,300px)_1fr]">
        <Section title="Users" contentClassName="px-0">
          <div className="relative px-4 pb-2">
            <SearchIcon className="pointer-events-none absolute top-2.5 left-6.5 size-4 text-muted-foreground" aria-hidden />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users…" className="pl-8" aria-label="Search users" />
          </div>
          <ul className="max-h-[70vh] overflow-y-auto">
            {shown.map((u) => {
              const cfg = configFor(db, u.id)
              return (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => setSelId(u.id)}
                    className={cn("w-full border-l-2 px-4 py-2 text-left text-sm hover:bg-muted/50", sel?.id === u.id ? "border-primary bg-muted/60" : "border-transparent")}
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{u.name}</span>
                      <span className="ml-auto shrink-0">
                        {u.role_id === "super_admin" ? <StatusBadge value="SUPER" tone="violet" label="Super admin" /> : cfg ? <StatusBadge value="CUSTOM" tone="blue" label="Custom" /> : <StatusBadge value="DEFAULT" tone="gray" label="Role default" />}
                      </span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{roleById(u.role_id)?.name}{u.status !== "ACTIVE" ? " · disabled" : ""}</div>
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
        {sel && <MatrixEditor key={sel.id} user={sel} users={users} />}
      </div>
    </>
  )
}

const schema = z.object({ pages: z.record(z.string(), z.array(z.enum(["view", "create", "update", "delete", "approve", "export"]))) })

function MatrixEditor({ user, users }: { user: User; users: User[] }) {
  const db = useDB()
  const ix = useIndex()
  const run = useRun()
  const { perms } = useSession()
  const cfg = configFor(db, user.id)
  const locked = user.role_id === "super_admin" || user.id === perms?.user.id
  const form = useZodForm(schema, { pages: cfg ? { ...Object.fromEntries(ALL_PAGES.map((h) => [h, []])), ...cfg.pages } : fullMatrix() })
  const pages = form.watch("pages") as Matrix
  const set = (next: Matrix) => form.setValue("pages", next, { shouldDirty: true })

  const has = (h: string, a: PageAction) => (pages[h] ?? []).includes(a)
  const toggle = (h: string, a: PageAction, on: boolean) => {
    let acts = new Set(pages[h] ?? [])
    if (on) {
      acts.add(a)
      acts.add("view") // every action needs View
    } else if (a === "view") acts = new Set() // no View → nothing on the page
    else acts.delete(a)
    set({ ...pages, [h]: FULL.filter((x) => acts.has(x)) })
  }
  const setRow = (h: string, on: boolean) => set({ ...pages, [h]: on ? [...FULL] : [] })
  const setMany = (hrefs: string[], a: PageAction | "all", on: boolean) => {
    const next = { ...pages }
    for (const h of hrefs) {
      if (a === "all") next[h] = on ? [...FULL] : []
      else {
        const acts = new Set(next[h] ?? [])
        if (on) {
          acts.add(a)
          acts.add("view")
        } else if (a === "view") acts.clear()
        else acts.delete(a)
        next[h] = FULL.filter((x) => acts.has(x))
      }
    }
    set(next)
  }
  const state = (hrefs: string[], a: PageAction | "all") => {
    const n = hrefs.filter((h) => (a === "all" ? (pages[h] ?? []).length === FULL.length : has(h, a))).length
    return n === 0 ? false : n === hrefs.length ? true : "mixed"
  }
  const copyFrom = (id: string) => {
    const src = configFor(db, id)
    set(src ? { ...Object.fromEntries(ALL_PAGES.map((h) => [h, []])), ...src.pages } : fullMatrix())
  }
  const granted = ALL_PAGES.filter((h) => has(h, "view")).length

  return (
    <Section
      title={<span className="flex flex-wrap items-center gap-2">{user.name} <span className="text-sm font-normal text-muted-foreground">{roleById(user.role_id)?.name}</span></span>}
      description={
        cfg
          ? `Custom permissions · ${granted}/${ALL_PAGES.length} pages · last changed ${fmtDateTime(cfg.updated_at)} by ${ix.user.get(cfg.updated_by)?.name ?? "—"}`
          : "Not customised yet: this user has their role's access. Saving the matrix below replaces it."
      }
      contentClassName="px-0"
    >
      {locked ? (
        <div className="px-4">
          <Callout tone="info" title={user.role_id === "super_admin" ? "Super Admin" : "Your own account"}>
            {user.role_id === "super_admin" ? "Super Admins always have full access to every page." : "Ask another administrator to change your own access."}
          </Callout>
        </div>
      ) : (
        <ZForm
          form={form}
          onSubmit={(v) => run((p) => savePagePermissions(user.id, v.pages as Matrix, p), `Permissions saved for ${user.name}`)}
        >
          <div className="flex flex-wrap items-center gap-2 px-4 pb-3">
            <Button type="button" size="sm" variant="outline" onClick={() => set(fullMatrix())}>Full access</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => set(Object.fromEntries(ALL_PAGES.map((h) => [h, ["view"] as PageAction[]])))}>View only</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => set(Object.fromEntries(ALL_PAGES.map((h) => [h, [] as PageAction[]])))}>No access</Button>
            <span className="flex items-center gap-1.5">
              <CopyIcon className="size-4 text-muted-foreground" aria-hidden />
              <NativeSelect size="sm" value="" onChange={(e) => e.target.value && copyFrom(e.target.value)} aria-label="Copy permissions from another user">
                <NativeSelectOption value="">Copy from user…</NativeSelectOption>
                {users.filter((u) => u.id !== user.id).map((u) => <NativeSelectOption key={u.id} value={u.id}>{u.name}</NativeSelectOption>)}
              </NativeSelect>
            </span>
            <span className="ml-auto flex gap-2">
              {cfg && (
                <Button type="button" size="sm" variant="ghost" onClick={() => run((p) => resetPagePermissions(user.id, p), `${user.name} is back on role-based access`)}>
                  <RotateCcwIcon /> Reset to role default
                </Button>
              )}
              <ZSubmit size="sm"><SaveIcon /> Save permissions</ZSubmit>
            </span>
          </div>
          <div className="max-h-[65vh] overflow-auto border-t">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className="py-2 pl-4 text-left font-medium">Page</th>
                  {PAGE_ACTIONS.map((a) => (
                    <th key={a.key} className="px-2 py-2 text-center font-medium" title={a.hint}>
                      <label className="flex flex-col items-center gap-1">
                        <span>{a.label}</span>
                        <HeadBox state={state(ALL_PAGES, a.key)} onChange={(on) => setMany(ALL_PAGES, a.key, on)} label={`${a.label} on every page`} />
                      </label>
                    </th>
                  ))}
                  <th className="px-2 py-2 pr-4 text-center font-medium">
                    <label className="flex flex-col items-center gap-1">
                      <span>All</span>
                      <HeadBox state={state(ALL_PAGES, "all")} onChange={(on) => setMany(ALL_PAGES, "all", on)} label="Everything on every page" />
                    </label>
                  </th>
                </tr>
              </thead>
              <tbody>
                {NAV.map((g) => {
                  const hrefs = g.items.map((i) => i.href)
                  return [
                    <tr key={g.label} className="bg-muted/40">
                      <td className="py-1.5 pl-4 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{g.label}</td>
                      {PAGE_ACTIONS.map((a) => (
                        <td key={a.key} className="text-center">
                          <HeadBox state={state(hrefs, a.key)} onChange={(on) => setMany(hrefs, a.key, on)} label={`${a.label} on all ${g.label} pages`} />
                        </td>
                      ))}
                      <td className="pr-4 text-center">
                        <HeadBox state={state(hrefs, "all")} onChange={(on) => setMany(hrefs, "all", on)} label={`Everything on all ${g.label} pages`} />
                      </td>
                    </tr>,
                    ...g.items.map((i) => (
                      <tr key={i.href} className="border-t hover:bg-muted/30">
                        <td className="py-1.5 pl-6">
                          <span className="flex items-center gap-2">
                            <i.icon className="size-4 text-muted-foreground" aria-hidden />
                            <span className={has(i.href, "view") ? "" : "text-muted-foreground line-through decoration-muted-foreground/50"}>{i.title}</span>
                          </span>
                        </td>
                        {PAGE_ACTIONS.map((a) => (
                          <td key={a.key} className="text-center">
                            <Checkbox className="mx-auto" checked={has(i.href, a.key)} onCheckedChange={(on) => toggle(i.href, a.key, !!on)} aria-label={`${a.label}: ${i.title}`} />
                          </td>
                        ))}
                        <td className="pr-4 text-center">
                          <Checkbox className="mx-auto" checked={(pages[i.href] ?? []).length === FULL.length} onCheckedChange={(on) => setRow(i.href, !!on)} aria-label={`Everything: ${i.title}`} />
                        </td>
                      </tr>
                    )),
                  ]
                })}
              </tbody>
            </table>
          </div>
          <p className="flex items-center gap-1.5 px-4 pt-3 text-xs text-muted-foreground">
            <ShieldCheckIcon className="size-3.5" aria-hidden /> Ticking Create, Update, Delete, Approve or Export also ticks View. Changes take effect for the user right away and are written to the audit log.
          </p>
        </ZForm>
      )}
    </Section>
  )
}

function HeadBox({ state, onChange, label }: { state: boolean | "mixed"; onChange: (on: boolean) => void; label: string }) {
  return <Checkbox className="mx-auto" checked={state === true} indeterminate={state === "mixed"} onCheckedChange={() => onChange(state !== true)} aria-label={label} />
}
