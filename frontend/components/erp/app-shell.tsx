"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Suspense, useMemo, useState, useTransition, type ReactNode } from "react"
import { BellIcon, ChevronsUpDownIcon, LogOutIcon, RotateCcwIcon, ShieldCheckIcon, UserRoundCogIcon, ClockIcon, PackageIcon } from "lucide-react"
import { NAV } from "./nav"
import { useSession } from "./session"
import { Omnibox } from "./omnibox"
import { cn } from "@/lib/utils"
import { useDB, usePrefs, setPrefs, resetDemoData } from "@/lib/store"
import { useIndex, useScopedJobIds } from "@/lib/lookups"
import { computeAlerts } from "@/lib/alerts"
import { fmtDateTime, initials } from "@/lib/format"
import { DEMO_NOW, reference } from "@/lib/seed"
import { logout, switchPersona } from "@/app/actions/auth"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, SidebarRail,
} from "@/components/ui/sidebar"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ThemeToggle } from "@/components/erp/theme-toggle"
import { ROLES_ENFORCED } from "@/lib/access-mode"

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/"
  if (href === "/jobs") return pathname === "/jobs" || (/^\/jobs\/[^/]+$/.test(pathname) && !["/jobs/documents", "/jobs/permits"].includes(pathname))
  if (href === "/warehouse") return pathname === "/warehouse"
  return pathname === href || pathname.startsWith(href + "/")
}

export function AppShell({ children }: { children: ReactNode }) {
  const { perms, loading, has, sees, canPage } = useSession()

  const groups = useMemo(
    () =>
      NAV.map((g) => ({
        ...g,
        items: g.items.filter((i) => (!g.module || sees(g.module)) && (!i.cap || (Array.isArray(i.cap) ? i.cap.some(has) : has(i.cap))) && canPage(i.href, "view")),
      })).filter((g) => g.items.length > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [perms, canPage],
  )

  return (
    <SidebarProvider>
      <Sidebar collapsible="icon" className="no-print">
        <SidebarHeader>
          <Link href="/" className="flex items-center gap-2 px-1 py-1.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-white">
              <PackageIcon className="size-4" aria-hidden />
            </div>
            <div className="min-w-0 leading-tight group-data-[collapsible=icon]:hidden">
              <div className="truncate text-sm font-semibold">Logistics ERP</div>
              <div className="truncate text-[11px] text-sidebar-foreground/60">Freight · C&F · Transport · WMS</div>
            </div>
          </Link>
        </SidebarHeader>
        <SidebarContent>
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-2 px-3 py-2">
                  <Skeleton className="h-3 w-24 bg-sidebar-accent" />
                  <Skeleton className="h-6 w-full bg-sidebar-accent" />
                  <Skeleton className="h-6 w-full bg-sidebar-accent" />
                </div>
              ))
            : (
                <Suspense fallback={<NavGroups groups={groups} pathname="" />}>
                  <ActiveNav groups={groups} />
                </Suspense>
              )}
        </SidebarContent>
        <SidebarFooter>
          <UserMenu />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="min-w-0 bg-background">
        <header className="no-print sticky top-0 z-20 flex h-14 items-center gap-2 border-b bg-background/90 px-3 backdrop-blur md:px-5">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mx-1 h-5" />
          <Omnibox />
          <div className="ml-auto flex items-center gap-1.5">
            <div className="hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs text-muted-foreground lg:flex" title="Demo clock pinned to the SRS baseline (Asia/Dhaka)">
              <ClockIcon className="size-3.5" aria-hidden /> {fmtDateTime(DEMO_NOW.toISOString())} BST
            </div>
            <ThemeToggle className="hidden sm:flex" />
            <NumberToggle />
            <AlertsBell />
          </div>
        </header>
        <main className="min-w-0 flex-1 p-3 md:p-6">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  )
}

function NumberToggle() {
  const { numberMode } = usePrefs()
  return (
    <div className="flex rounded-md border p-0.5 text-xs" role="group" aria-label="Number grouping">
      {(["lakh", "intl"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => setPrefs({ numberMode: m })}
          aria-pressed={numberMode === m}
          className={cn("rounded px-2 py-0.5", numberMode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {m === "lakh" ? "Lakh/Cr" : "Intl"}
        </button>
      ))}
    </div>
  )
}

function AlertsBell() {
  const db = useDB()
  const ix = useIndex()
  const jobIds = useScopedJobIds()
  const alerts = useMemo(() => computeAlerts(db, ix, jobIds), [db, ix, jobIds])
  const critical = alerts.filter((a) => a.severity === "critical").length
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={`Alerts: ${alerts.length}, ${critical} critical`} />}>
        <BellIcon />
        {alerts.length > 0 && (
          <span className={cn("absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white", critical ? "bg-red-600" : "bg-amber-500")}>{alerts.length}</span>
        )}
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Operational alerts</SheetTitle>
          <SheetDescription>Automated sweeps: free-time clocks, GD deadline, cutoffs, DO expiry, RTGS window, licences, fleet.</SheetDescription>
        </SheetHeader>
        <ul className="space-y-2 px-4 pb-6">
          {alerts.map((a) => (
            <li key={a.id}>
              <Link href={a.href} className="block rounded-lg border p-3 hover:bg-muted/50">
                <div className="flex items-start gap-2">
                  <span className={cn("mt-1 size-2 shrink-0 rounded-full", a.severity === "critical" ? "bg-[var(--status-critical)]" : a.severity === "warning" ? "bg-[var(--status-warning)]" : "bg-[var(--series-1)]")} aria-hidden />
                  <div className="min-w-0">
                    <div className="text-sm font-medium">
                      <span className="sr-only">{a.severity}: </span>
                      {a.title}
                    </div>
                    <div className="text-xs text-muted-foreground">{a.detail}</div>
                    <div className="mt-1 text-[10px] text-muted-foreground uppercase">{a.category.replace("_", " ")} · {a.rule}</div>
                  </div>
                </div>
              </Link>
            </li>
          ))}
          {alerts.length === 0 && <li className="text-sm text-muted-foreground">No alerts in your scope.</li>}
        </ul>
      </SheetContent>
    </Sheet>
  )
}

export function UserMenu({ compact = false }: { compact?: boolean }) {
  const { perms } = useSession()
  const [open, setOpen] = useState(false)
  if (!perms) return <Skeleton className="h-10 w-full bg-sidebar-accent" />
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <button
              type="button"
              className={cn("flex w-full items-center gap-2 rounded-lg p-1.5 text-left hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none", compact && "hover:bg-muted")}
            />
          }
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-white">{initials(perms.user.name)}</span>
          <span className="min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
            <span className="block truncate text-sm font-medium">{perms.user.name}</span>
            <span className={cn("block truncate text-[11px]", compact ? "text-muted-foreground" : "text-sidebar-foreground/60")}>{perms.role.name}</span>
          </span>
          <ChevronsUpDownIcon className="size-4 opacity-60 group-data-[collapsible=icon]:hidden" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-72">
          <DropdownMenuGroup>
            <DropdownMenuLabel>
              <div className="text-sm font-medium text-foreground">{perms.user.name}</div>
              <div className="text-xs font-normal">{perms.user.email}</div>
              <div className="mt-1 flex flex-wrap gap-1 text-[11px] font-normal">
                <span className="rounded bg-muted px-1">{perms.role.name}</span>
                {perms.user.branch_ids.map((b) => (
                  <span key={b} className="rounded bg-muted px-1">{reference.branches.find((x) => x.id === b)?.code}</span>
                ))}
                {perms.role.mfa_required && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1 text-emerald-800">
                    <ShieldCheckIcon className="size-3" aria-hidden /> MFA
                  </span>
                )}
              </div>
            </DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {ROLES_ENFORCED && (
            <DropdownMenuItem onClick={() => setOpen(true)}>
              <UserRoundCogIcon /> Switch demo persona…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => {
              if (window.confirm("Reset all demo data to the generated JSON? Your changes in this browser will be discarded.")) resetDemoData()
            }}
          >
            <RotateCcwIcon /> Reset demo data
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <div className="flex items-center justify-between gap-2 px-2 py-1 text-sm">
            Theme <ThemeToggle />
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => logout()}>
            <LogOutIcon /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <PersonaDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

export function PersonaDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const db = useDB()
  const { perms } = useSession()
  const [pending, start] = useTransition()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Switch demo persona</DialogTitle>
          <DialogDescription>Each persona has the role, branch/port scope and approval ceiling from the SRS role matrix (§3.4).</DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
          {db.users.map((u) => {
            const role = reference.roles.find((r) => r.id === u.role_id)!
            const current = u.id === perms?.user.id
            return (
              <button
                key={u.id}
                type="button"
                disabled={pending || current}
                onClick={() => start(() => switchPersona(u.id))}
                className={cn("flex items-center gap-2 rounded-lg border p-2 text-left hover:bg-muted disabled:opacity-60", current && "border-primary ring-1 ring-primary")}
              >
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold", role.class === "PORTAL" ? "bg-amber-100 text-amber-900" : "bg-primary/10 text-primary")}>{initials(u.name)}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{u.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{role.name}</span>
                </span>
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

type NavGroup = (typeof NAV)[number]

/** usePathname is request data: read it inside Suspense so dynamic routes can prerender the shell. */
function ActiveNav({ groups }: { groups: NavGroup[] }) {
  return <NavGroups groups={groups} pathname={usePathname()} />
}

function NavGroups({ groups, pathname }: { groups: NavGroup[]; pathname: string }) {
  return (
    <>
      {groups.map((g) => (
                <SidebarGroup key={g.label} className="py-1">
                  <SidebarGroupLabel className="text-sidebar-foreground/50">{g.label}</SidebarGroupLabel>
                  <SidebarMenu>
                    {g.items.map((i) => (
                      <SidebarMenuItem key={i.href}>
                        <SidebarMenuButton
                          isActive={isActive(pathname, i.href)}
                          tooltip={i.title}
                          render={<Link href={i.href} />}
                          className="data-active:bg-sidebar-primary data-active:text-white"
                        >
                          <i.icon aria-hidden />
                          <span>{i.title}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
              ))}
    </>
  )
}
