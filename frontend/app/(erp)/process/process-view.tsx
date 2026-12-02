"use client"

import Link from "next/link"
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { useScopedJobs } from "@/lib/lookups"
import { MODULES } from "@/lib/rbac"
import { Guard, useSession } from "@/components/erp/session"
import { PageHeader } from "@/components/erp/ui"
import { cn } from "@/lib/utils"

/** Where each of the 35 SRS steps is performed in this frontend. */
export const STEP_HREF: Record<number, string> = {
  1: "/crm/inquiries", 2: "/crm/cost-sheets", 3: "/crm/quotations", 4: "/jobs", 5: "/jobs/documents", 6: "/jobs/documents",
  7: "/freight/bookings", 8: "/freight/bookings", 9: "/freight/tracking", 10: "/freight/arrivals",
  11: "/customs/declarations", 12: "/customs/declarations", 13: "/customs/duty-calculator", 14: "/customs/duty-payments", 15: "/customs/demurrage", 16: "/customs/gate-passes",
  17: "/transport/trips", 18: "/transport/trips", 19: "/transport/expenses", 20: "/transport/trips", 21: "/transport/pods", 22: "/transport/empty-returns",
  23: "/warehouse/grn", 24: "/warehouse/inventory", 25: "/warehouse",
  26: "/finance/job-costing", 27: "/finance/invoices", 28: "/finance/receivables", 29: "/finance/payables", 30: "/finance/closing",
  31: "/mis", 32: "/fleet", 33: "/hr", 34: "/compliance", 35: "/feedback",
}

export function ProcessView() {
  return (
    <Guard>
      <Process />
    </Guard>
  )
}

function Process() {
  useDB()
  const jobs = useScopedJobs()
  const { sees } = useSession()
  const { phases, steps } = reference.process
  const active = jobs.filter((j) => j.status === "ACTIVE")
  return (
    <>
      <PageHeader
        title="Process map — 35 steps"
        description="The Bangladesh freight, C&F, transport and warehousing lifecycle as the SRS defines it: eight phases, each owned by one ERP module. Counts show active jobs in your scope currently at each step; steps in modules your role can’t open are greyed out."
      />
      <div className="space-y-4">
        {phases.map((ph) => {
          const mod = MODULES.find((m) => m.key === ph.module)
          const visible = sees(ph.module)
          const here = active.filter((j) => j.step >= ph.steps[0] && j.step <= ph.steps[1]).length
          return (
            <section key={ph.phase} className={cn("rounded-xl border bg-card p-4", !visible && "opacity-60")}>
              <header className="mb-3 flex flex-wrap items-baseline gap-2">
                <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">Phase {ph.phase}</span>
                <h2 className="font-semibold">{ph.name}</h2>
                <span className="text-xs text-muted-foreground">Steps {ph.steps[0]}–{ph.steps[1]} · {ph.module} {mod?.name}</span>
                {here > 0 && <span className="ml-auto text-xs text-muted-foreground">{here} active job(s) in this phase</span>}
              </header>
              <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {steps.filter((s) => s.phase === ph.phase).map((s) => {
                  const n = active.filter((j) => j.step === s.step).length
                  const body = (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold tabular">{s.step}</span>
                        <span className="font-medium">{s.name}</span>
                        {n > 0 && <span className="ml-auto rounded-full bg-[var(--series-1)] px-1.5 text-[11px] font-medium text-white tabular">{n}</span>}
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground">{s.activities}</p>
                      <p className="mt-1.5 text-[11px]"><span className="text-muted-foreground">Owner</span> {s.owner} · <span className="text-muted-foreground">Output</span> {s.output}</p>
                    </>
                  )
                  return (
                    <li key={s.step}>
                      {visible ? (
                        <Link href={STEP_HREF[s.step] ?? "/"} className="block h-full rounded-lg border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40">{body}</Link>
                      ) : (
                        <div className="h-full rounded-lg border border-dashed p-3">{body}</div>
                      )}
                    </li>
                  )
                })}
              </ol>
            </section>
          )
        })}
      </div>
    </>
  )
}
