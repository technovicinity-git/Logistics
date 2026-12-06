"use client"

import { useSearchParams } from "next/navigation"
import { CameraIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { EXPENSE_CATEGORIES, submitTripExpense } from "@/lib/transport"
import { clientId, enqueue, isOffline } from "@/lib/offline"
import { fmtDateTime, labelize } from "@/lib/format"
import { EmptyState, Money, PageHeader, StatusBadge } from "@/components/erp/ui"
import { OfflineToggle, SyncBanner } from "@/components/erp/offline-controls"
import { useRun } from "@/components/erp/actions"
import { RequiredMark, useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { optText, positive, z } from "@/lib/validation"
import { Controller } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { useMyTrips } from "../use-my-trips"

const expenseSchema = z
  .object({
    tripId: z.string(),
    category: z.enum(EXPENSE_CATEGORIES),
    amount: positive("Amount").max(100_000, "Amount looks too high for one voucher (max ৳1,00,000)"),
    photo: z.boolean(),
    note: optText("Note", 200),
  })
  .refine((v) => v.category === "MISC" || v.photo, { path: ["photo"], message: "Photograph the voucher (required except for misc.)" })
  .refine((v) => v.category !== "MISC" || v.note.length >= 5, { path: ["note"], message: "Say what the misc. expense was for" })

export function ExpenseForm() {
  const db = useDB()
  const run = useRun()
  const trips = useMyTrips().filter((t) => t.status !== "CANCELLED")
  const q = useSearchParams().get("trip")
  const form = useZodForm(expenseSchema, { tripId: q ?? "", category: "FUEL", amount: Number.NaN, photo: false, note: "" })
  const [tripId, cat] = form.watch(["tripId", "category"])
  const trip = trips.find((t) => t.id === (tripId || trips[0]?.id))
  if (!trip) return <EmptyState title="No trip assigned">Expenses are logged against a trip.</EmptyState>
  const mine = db.trip_expenses.filter((e) => e.trip_id === trip.id)

  const submit = async (v: z.output<typeof expenseSchema>) => {
    const input = { tripId: trip.id, category: v.category, amount: v.amount, photo: v.photo, note: v.note }
    const reset = () => form.reset({ tripId: v.tripId, category: v.category, amount: Number.NaN, photo: false, note: "" })
    if (isOffline()) {
      enqueue({ clientId: clientId(), at: new Date().toISOString(), kind: "expense", label: `${labelize(v.category)} ৳${v.amount} on ${trip.trip_no}`, input })
      toast.add({ title: "Saved on device", description: "Will sync when you’re back online.", type: "success" })
      reset()
      return
    }
    if (await run((p) => submitTripExpense({ ...input, clientId: clientId() }, p), "Expense submitted for approval")) reset()
  }

  return (
    <div>
      <PageHeader eyebrow="Field operations" title="Trip expense" description="Record a road expense against a trip (toll, fuel, police, loading…). A voucher photo is required except for miscellaneous items; expenses are approved and settled against the driver advance." actions={<OfflineToggle />} />
      <SyncBanner />
      <ZForm form={form} onSubmit={submit} className="max-w-2xl space-y-4">
        <div className="space-y-3 rounded-xl border bg-card p-4">
          <ZSelect name="tripId" label="Trip" options={trips.map((t) => ({ value: t.id, label: `${t.trip_no} · ${t.route}` }))} />
          <Controller
            control={form.control}
            name="category"
            render={({ field }) => (
              <div className="grid gap-1.5" role="radiogroup" aria-label="Category">
                <span className="text-xs font-medium">Category<RequiredMark /></span>
                <div className="grid grid-cols-4 gap-1.5">
                  {EXPENSE_CATEGORIES.map((c) => <Button key={c} type="button" role="radio" aria-checked={field.value === c} variant={field.value === c ? "default" : "outline"} onClick={() => field.onChange(c)}>{labelize(c)}</Button>)}
                </div>
              </div>
            )}
          />
          <ZInput name="amount" label="Amount (BDT)" type="number" min={0} inputMode="numeric" inputClassName="tabular" />
          <Controller
            control={form.control}
            name="photo"
            render={({ field, fieldState }) => (
              <div className="grid gap-1.5">
                <span className="text-xs font-medium">{cat === "MISC" ? "Voucher photo (optional for misc.)" : <>Voucher photo<RequiredMark /></>}</span>
                <label className={`flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed text-sm ${fieldState.error ? "border-destructive" : ""}`}>
                  <CameraIcon className="size-4" /> {field.value ? "Voucher attached ✓" : "Photograph the receipt"}
                  <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => field.onChange(!!e.target.files?.length)} />
                </label>
                {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
              </div>
            )}
          />
          <ZInput name="note" label="Note" placeholder="e.g. Toll at Meghna bridge" />
        </div>
        <ZSubmit>Submit expense</ZSubmit>
      </ZForm>
      <section>
        <h2 className="mb-2 text-sm font-semibold text-muted-foreground">On this trip · advance <Money value={trip.driver_advance_bdt} decimals={0} /></h2>
        <ul className="divide-y rounded-xl border bg-card text-sm">
          {mine.length === 0 && <li className="px-3 py-2 text-xs text-muted-foreground">Nothing yet.</li>}
          {mine.map((e) => (
            <li key={e.id} className="flex items-center gap-2 px-3 py-2">
              <span>{labelize(e.category)}</span>
              <span className="text-xs text-muted-foreground">{fmtDateTime(e.submitted_at)}</span>
              <span className="ml-auto"><Money value={e.amount_bdt} decimals={0} /></span>
              <StatusBadge value={e.status} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
