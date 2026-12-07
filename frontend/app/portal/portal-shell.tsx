"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { ThemeToggle } from "@/components/erp/theme-toggle"
import { LogOutIcon } from "lucide-react"
import { logout } from "@/app/actions/auth"
import { useDB } from "@/lib/store"
import { useSession } from "@/components/erp/session"
import { Skeleton } from "@/components/ui/skeleton"
import { Button } from "@/components/ui/button"
import { PortalAsPicker, PortalAsProvider, usePortalAs } from "./portal-as"
import { LogoMark } from "@/components/erp/logo"

export function PortalShell({ children }: { children: ReactNode }) {
  return (
    <PortalAsProvider>
      <Shell>{children}</Shell>
    </PortalAsProvider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const db = useDB()
  const { perms, loading } = useSession()
  const { partyId, preview } = usePortalAs()
  const party = db.parties.find((p) => p.id === partyId)
  return (
    <div className="min-h-dvh bg-muted/40">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3">
          <Link href="/portal" className="flex items-center gap-2 font-semibold"><LogoMark className="size-8" /> Partner Portal</Link>
          {preview ? <PortalAsPicker /> : <span className="text-sm text-muted-foreground">{party?.name}</span>}
          <span className="ml-auto text-right text-xs leading-tight">{perms?.user.name}<span className="block text-muted-foreground">{perms?.role.name}</span></span>
          <ThemeToggle />
          <Button size="sm" variant="ghost" onClick={() => logout()}><LogOutIcon /> Sign out</Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{loading && <Skeleton className="h-64 w-full" />}<div hidden={loading}>{children}</div></main>
      <footer className="mx-auto max-w-6xl px-4 pb-6 text-xs text-muted-foreground">You see only records that belong to your organisation (object-level authorization). All activity is logged.</footer>
    </div>
  )
}
