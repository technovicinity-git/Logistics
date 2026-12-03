"use client"

import { useState } from "react"
import { useSearchParams } from "next/navigation"
import { CameraIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { EXPENSE_CATEGORIES, submitTripExpense } from "@/lib/transport"
import { clientId, enqueue, isOffline } from "@/lib/offline"
import { fmtDateTime, labelize } from "@/lib/format"
import { EmptyState, Money, StatusBadge } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
import { toast } from "@/components/ui/toast"
import { useMyTrips } from "../use-my-trips"

export function ExpenseForm() {
  const db = useDB()
  const run = useRun()
  const trips = useMyTrips().filter((t) => t.status !== "CANCELLED")
  const q = useSearchParams().get("trip")
  const [tripId, setTripId] = useState(q ?? "")
  const [cat, setCat] = useState<string>("FUEL")
  const [amt, setAmt] = useState("")
  const [photo, setPhoto] = useState(false)
  const [note, setNote] = useState("")
  const trip = trips.find((t) => t.id === (tripId || trips[0]?.id))
  if (!trip) return <EmptyState title="No trip assigned">Expenses are logged against a trip.</EmptyState>
  const mine = db.trip_expenses.filter((e) => e.trip_id === trip.id)

  const submit = async () => {
    const input = { tripId: trip.id, category: cat, amount: Number(amt), photo, note }
    const reset = () => {
      setAmt("")
      setPhoto(false)
      setNote("")
    }
    if (isOffline()) {
      if (!(input.amount > 0)) return toast.add({ title: "Amount required", type: "error" })
      enqueue({ clientId: clientId(), at: new Date().toISOString(), kind: "expense", label: `${labelize(cat)} ৳${amt} on ${trip.trip_no}`, input })
      toast.add({ title: "Saved on device", description: "Will sync when you’re back online.", type: "success" })
      reset()
      return
    }
    if (await run((p) => submitTripExpense({ ...input, clientId: clientId() }, p), "Expense submitted for approval")) reset()
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Trip expense</h1>
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <Fld label="Trip">
          <NativeSelect className="h-11 w-full" value={trip.id} onChange={(e) => setTripId(e.target.value)}>
            {trips.map((t) => <NativeSelectOption key={t.id} value={t.id}>{t.trip_no} · {t.route}</NativeSelectOption>)}
          </NativeSelect>
        </Fld>
        <Fld label="Category">
          <div className="grid grid-cols-4 gap-1.5">
            {EXPENSE_CATEGORIES.map((c) => <Button key={c} type="button" variant={cat === c ? "default" : "outline"} className="h-11" onClick={() => setCat(c)}>{labelize(c)}</Button>)}
          </div>
        </Fld>
        <Fld label="Amount (BDT)"><Input className="h-11 text-lg" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value.replace(/\D/g, ""))} /></Fld>
        <Fld label={cat === "MISC" ? "Voucher photo (optional for misc.)" : "Voucher photo (required)"}>
          <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed text-sm">
            <CameraIcon className="size-4" /> {photo ? "Voucher attached ✓" : "Photograph the receipt"}
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => setPhoto(!!e.target.files?.length)} />
          </label>
        </Fld>
        <Fld label="Note"><Input className="h-11" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Toll at Meghna bridge" /></Fld>
      </div>
      <Button className="h-12 w-full text-base" onClick={submit}>Submit expense</Button>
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
