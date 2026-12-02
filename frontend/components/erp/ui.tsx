"use client"

import Link from "next/link"
import type { ReactNode } from "react"
import { LockIcon, InfoIcon, CircleCheckIcon, TriangleAlertIcon, OctagonAlertIcon, CircleDashedIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePrefs } from "@/lib/store"
import { money, moneyShort, labelize } from "@/lib/format"
import { useSession } from "./session"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/* ---------------- page chrome ---------------- */

export function PageHeader({ title, description, actions, steps, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; steps?: string; eyebrow?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {(eyebrow || steps) && (
          <div className="mb-1 flex items-center gap-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {eyebrow}
            {steps && (
              <Link href="/process" className="rounded bg-primary/10 px-1.5 py-0.5 text-primary normal-case hover:bg-primary/15">
                {steps}
              </Link>
            )}
          </div>
        )}
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Section({ title, description, action, children, className, contentClassName }: { title?: ReactNode; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; contentClassName?: string }) {
  return (
    <Card className={cn("gap-3", className)}>
      {(title || action) && (
        <CardHeader>
          {title && <CardTitle>{title}</CardTitle>}
          {description && <CardDescription>{description}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={contentClassName}>{children}</CardContent>
    </Card>
  )
}

export function Stat({ label, value, hint, icon, tone = "default", href }: { label: ReactNode; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: "default" | "good" | "warning" | "critical"; href?: string }) {
  const body = (
    <Card size="sm" className={cn("h-full gap-1 transition-colors", href && "hover:ring-primary/40")}>
      <CardContent className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
          <span>{label}</span>
          {icon && <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>}
        </div>
        <div className="text-2xl font-semibold tracking-tight tabular">{value}</div>
        {hint && (
          <div className={cn("flex items-center gap-1 text-xs", tone === "critical" ? "text-red-700" : tone === "warning" ? "text-amber-700" : tone === "good" ? "text-emerald-700" : "text-muted-foreground")}>
            {tone === "critical" && <OctagonAlertIcon className="size-3.5" aria-hidden />}
            {tone === "warning" && <TriangleAlertIcon className="size-3.5" aria-hidden />}
            {tone === "good" && <CircleCheckIcon className="size-3.5" aria-hidden />}
            {hint}
          </div>
        )}
      </CardContent>
    </Card>
  )
  return href ? (
    <Link href={href} className="block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  )
}

export function KV({ items, cols = 2 }: { items: [ReactNode, ReactNode][]; cols?: 1 | 2 | 3 | 4 }) {
  const grid = { 1: "sm:grid-cols-1", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols]
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3", grid)}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="truncate text-sm font-medium">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  )
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-center">
      <div className="text-muted-foreground [&_svg]:size-7">{icon ?? <CircleDashedIcon />}</div>
      <div className="text-sm font-medium">{title}</div>
      {children && <div className="max-w-sm text-xs text-muted-foreground">{children}</div>}
    </div>
  )
}

export function Callout({ tone = "info", title, children, action }: { tone?: "info" | "warning" | "critical" | "good"; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  const styles = {
    info: "border-sky-200 bg-sky-50 text-sky-950",
    warning: "border-amber-200 bg-amber-50 text-amber-950",
    critical: "border-red-200 bg-red-50 text-red-950",
    good: "border-emerald-200 bg-emerald-50 text-emerald-950",
  }[tone]
  const Icon = { info: InfoIcon, warning: TriangleAlertIcon, critical: OctagonAlertIcon, good: CircleCheckIcon }[tone]
  return (
    <div role={tone === "critical" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-lg border p-3 text-sm", styles)}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{title}</div>
        {children && <div className="mt-0.5 text-[13px] opacity-90">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

/* ---------------- status badges ---------------- */

type Tone = "green" | "amber" | "red" | "blue" | "violet" | "gray" | "sky"
const TONE: Record<string, Tone> = {
  // generic
  ACTIVE: "blue", CLOSED: "gray", VALID: "green", EXPIRING: "amber", EXPIRED: "red", OPEN: "amber", DUE: "amber", FILED: "green", UPCOMING: "gray",
  // crm
  NEW: "sky", COSTING: "violet", QUOTED: "blue", WON: "green", LOST: "gray", DRAFT: "gray", SENT: "blue", NEGOTIATION: "violet", PENDING_APPROVAL: "amber", APPROVED: "green", FROZEN: "green", REJECTED: "red", BLOCKED: "red", PASSED: "green", OVERRIDDEN: "amber",
  // job stages
  OPENED: "sky", DOCS_PENDING: "amber", DOCS_VERIFIED: "blue", BOOKED: "blue", STUFFED: "violet", IN_TRANSIT: "violet", ARRIVED: "amber", GD_FILED: "blue", ASSESSED: "amber", DUTY_PAID: "blue", RELEASED: "green", SHIPPED: "green", IN_DELIVERY: "violet", DELIVERED: "green", BILLED: "blue",
  // docs / permits
  RECEIVED: "blue", MISSING: "red", VERIFIED: "green", CLEAN: "green", PENDING: "amber", INFECTED: "red", SUBMITTED: "blue", QUERY: "amber", DISCREPANCY_OPEN: "red", WAIVED: "amber",
  // freight / customs
  CONFIRMED: "blue", SAILED: "violet", REQUESTED: "amber", PAID: "green", LODGED: "blue", DEPOSITED: "green", NOT_REQUESTED: "gray", ISSUED: "blue", USED: "green",
  BLUE: "blue", GREEN: "green", YELLOW: "amber", RED: "red",
  // transport / wms
  PLANNED: "gray", DISPATCHED: "blue", CANCELLED: "gray", GOOD: "green", DAMAGE: "red", SHORTAGE: "red", WET: "red", SEAL_TAMPERED: "red", HELD: "amber", REFUND_PENDING: "amber", REFUNDED: "green", DEDUCTED: "red",
  AVAILABLE: "green", QUARANTINE: "red", RESERVED: "violet", IN_MAINTENANCE: "amber", SCHEDULED: "gray", WRITE_OFF_PENDING: "amber", RECONCILED: "green", COMPLETED: "green", VARIANCE_REVIEW: "amber", PICKING: "violet",
  // finance
  FINALIZED: "green", OK: "green", OVERRUN_PENDING_APPROVAL: "amber", SURVEY: "violet", SETTLED: "green", DISBURSED: "green",
  // alerts
  NONE: "gray", T48: "amber", T24: "red", IN_FREE_TIME: "green", CHARGING: "red", STOPPED: "gray", NOT_STARTED: "gray",
}
const TONE_CLASS: Record<Tone, string> = {
  green: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  amber: "bg-amber-50 text-amber-800 ring-amber-600/25",
  red: "bg-red-50 text-red-800 ring-red-600/20",
  blue: "bg-blue-50 text-blue-800 ring-blue-600/20",
  violet: "bg-violet-50 text-violet-800 ring-violet-600/20",
  sky: "bg-sky-50 text-sky-800 ring-sky-600/20",
  gray: "bg-zinc-100 text-zinc-700 ring-zinc-500/20",
}
const LABEL: Record<string, string> = { OK: "Within budget", APPROVED_OVERRUN: "Overrun approved", T48: "≤ 48 h", T24: "≤ 24 h", GD_FILED: "GD filed", DOCS_VERIFIED: "Docs verified", DOCS_PENDING: "Docs pending", OVERRUN_PENDING_APPROVAL: "Overrun — approval", DISCREPANCY_OPEN: "Discrepancy open" }

export function StatusBadge({ value, tone, label, className }: { value: string | null | undefined; tone?: Tone; label?: string; className?: string }) {
  if (!value) return <span className="text-muted-foreground">—</span>
  const t = tone ?? TONE[value] ?? "gray"
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", TONE_CLASS[t], className)}>
      {label ?? LABEL[value] ?? labelize(value)}
    </span>
  )
}

/* ---------------- money (BOPLA-aware) ---------------- */

export function Money({ value, sensitive = false, short = false, className, decimals }: { value: number | null | undefined; sensitive?: boolean; short?: boolean; className?: string; decimals?: number }) {
  const { numberMode } = usePrefs()
  const { margin } = useSession()
  if (sensitive && !margin) return <Masked />
  return <span className={cn("tabular whitespace-nowrap", className)}>{short ? moneyShort(value, numberMode) : money(value, numberMode, { decimals })}</span>
}

export function Masked({ label = "Masked" }: { label?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex cursor-help items-center gap-1 rounded bg-zinc-100 px-1.5 text-xs text-zinc-500" />}>
        <LockIcon className="size-3" aria-hidden />
        {label}
      </TooltipTrigger>
      <TooltipContent>Hidden by field-level authorization (BOPLA). Requires finance.job_cost.view_margin.</TooltipContent>
    </Tooltip>
  )
}

export function useMoney() {
  const { numberMode } = usePrefs()
  return { fmt: (n: number | null | undefined, d = 2) => money(n, numberMode, { decimals: d }), short: (n: number | null | undefined) => moneyShort(n, numberMode), mode: numberMode }
}

/* ---------------- small helpers ---------------- */

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("font-mono text-[12.5px] tracking-tight", className)}>{children}</span>
}

export function RowLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="font-medium text-primary hover:underline">
      {children}
    </Link>
  )
}

export function Bar({ value, max, tone = "blue" }: { value: number; max: number; tone?: "blue" | "amber" | "red" | "green" }) {
  const p = max > 0 ? Math.min(100, (value / max) * 100) : 0
  const c = { blue: "bg-[var(--series-1)]", amber: "bg-amber-500", red: "bg-red-500", green: "bg-emerald-600" }[tone]
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="meter" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full", c)} style={{ width: `${p}%` }} />
    </div>
  )
}
