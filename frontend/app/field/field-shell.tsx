"use client"

import Link from "next/link"
import { Suspense, type ReactNode } from "react"
import { usePathname } from "next/navigation"
import { ThemeToggle } from "@/components/erp/theme-toggle"
import { CloudOffIcon, CloudIcon, LogOutIcon, RefreshCwIcon, TruckIcon, PenLineIcon, ReceiptIcon, DoorOpenIcon } from "lucide-react"
import { logout } from "@/app/actions/auth"
import { flush, setOffline, useOffline } from "@/lib/offline"
import { useSession } from "@/components/erp/session"
import { toast } from "@/components/ui/toast"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

const TABS = [
  { href: "/field", label: "Trips", icon: TruckIcon, cap: "field.pod" },
  { href: "/field/pod", label: "e-POD", icon: PenLineIcon, cap: "field.pod" },
  { href: "/field/trip-expense", label: "Expense", icon: ReceiptIcon, cap: "field.trip_expense" },
  { href: "/field/port-gate", label: "Port gate", icon: DoorOpenIcon, cap: "field.port_gate" },
]

export function FieldShell({ children }: { children: ReactNode }) {
  const { perms, can, loading } = useSession()
  const { queue, offline } = useOffline()
  const tabs = TABS.filter((t) => can(t.cap))
  const sync = () => {
    if (!perms) return
    setOffline(false)
    const r = flush(perms)
    toast.add({ title: r.failed.length ? `Synced ${r.synced}, ${r.failed.length} failed` : `Synced ${r.synced} queued action(s)`, description: r.failed.map((f) => `${f.a.label}: ${f.err.title}`).join("; ") || undefined, type: r.failed.length ? "error" : "success" })
  }
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col bg-muted/40">
      <header className="sticky top-0 z-20 flex items-center gap-2 bg-[#1d3f7a] px-4 py-3 text-white">
        <TruckIcon className="size-5" aria-hidden />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-sm font-semibold">ERP Field</div>
          <div className="truncate text-[11px] opacity-80">{loading ? "…" : `${perms?.user.name} · ${perms?.role.name}`}</div>
        </div>
        <button
          type="button"
          onClick={() => setOffline(!offline)}
          className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium", offline ? "bg-amber-400 text-amber-950" : "bg-white/15")}
          aria-pressed={offline}
          title="Simulate losing connectivity"
        >
          {offline ? <CloudOffIcon className="size-3.5" /> : <CloudIcon className="size-3.5" />} {offline ? "Offline" : "Online"}
        </button>
        <ThemeToggle tone="inverse" />
        <button type="button" onClick={() => logout()} className="rounded-full p-1.5 hover:bg-white/15" aria-label="Sign out"><LogOutIcon className="size-4" /></button>
      </header>
      {queue.length > 0 && (
        <div className="flex items-center gap-2 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          <span className="flex-1">{queue.length} action(s) saved on this device, waiting to sync</span>
          {!offline && <button type="button" onClick={sync} className="inline-flex items-center gap-1 font-medium underline"><RefreshCwIcon className="size-3.5" /> Sync now</button>}
        </div>
      )}
      <main className="flex-1 p-4 pb-24">{loading && <Skeleton className="h-48 w-full" />}<div hidden={loading}>{children}</div></main>
      <Suspense fallback={null}>
        <BottomNav tabs={tabs} />
      </Suspense>
    </div>
  )
}

function BottomNav({ tabs }: { tabs: typeof TABS }) {
  const path = usePathname()
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-md border-t bg-card" aria-label="Field navigation">
      {tabs.map((t) => {
        const active = t.href === "/field" ? path === "/field" : path.startsWith(t.href)
        return (
          <Link key={t.href} href={t.href} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px]", active ? "font-semibold text-primary" : "text-muted-foreground")}>
            <t.icon className="size-5" aria-hidden />
            {t.label}
          </Link>
        )
      })}
    </nav>
  )
}
