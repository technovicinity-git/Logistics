"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { CameraIcon, CloudOffIcon, EraserIcon, MapPinIcon } from "lucide-react"
import { capturePod } from "@/lib/transport"
import { clientId, enqueue, isOffline, useOffline } from "@/lib/offline"
import type { Pod } from "@/lib/types"
import { EmptyState, Mono, PageHeader } from "@/components/erp/ui"
import { OfflineToggle, SyncBanner } from "@/components/erp/offline-controls"
import { useRun } from "@/components/erp/actions"
import { RequiredMark, useZodForm, ZForm, ZInput, ZSelect, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { optText, text, z } from "@/lib/validation"
import { Controller } from "react-hook-form"
import { toast } from "@/components/ui/toast"
import { useMyTrips } from "../use-my-trips"

const CONDITIONS: [Pod["condition"], string][] = [["GOOD", "Good — no exceptions"], ["SHORTAGE", "Shortage"], ["DAMAGE", "Damage"], ["WET", "Wet / water damage"], ["SEAL_TAMPERED", "Seal tampered"]]

/** Finger/mouse signature pad on a canvas. */
function SignaturePad({ onChange }: { onChange: (signed: boolean) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [((e.clientX - r.left) * e.currentTarget.width) / r.width, ((e.clientY - r.top) * e.currentTarget.height) / r.height] as const
  }
  const clear = () => {
    const c = ref.current!
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height)
    onChange(false)
  }
  return (
    <div>
      <canvas
        ref={ref}
        width={600}
        height={200}
        className="h-32 w-full touch-none rounded-lg border bg-white"
        aria-label="Consignee signature"
        onPointerDown={(e) => {
          drawing.current = true
          const ctx = e.currentTarget.getContext("2d")!
          const [x, y] = pos(e)
          ctx.lineWidth = 3
          ctx.lineCap = "round"
          ctx.strokeStyle = "#111827"
          ctx.beginPath()
          ctx.moveTo(x, y)
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return
          const ctx = e.currentTarget.getContext("2d")!
          const [x, y] = pos(e)
          ctx.lineTo(x, y)
          ctx.stroke()
          onChange(true)
        }}
        onPointerUp={() => (drawing.current = false)}
        onPointerLeave={() => (drawing.current = false)}
      />
      <button type="button" onClick={clear} className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground"><EraserIcon className="size-3.5" /> Clear signature</button>
    </div>
  )
}

const podSchema = z
  .object({
    tripId: z.string(),
    recipient_name: text("Recipient’s name", 3, 80),
    recipient_id: z.string().trim().regex(/^[A-Za-z0-9-]{4,20}$/, "Enter the NID or staff ID (4–20 letters or digits)"),
    condition: z.enum(["GOOD", "SHORTAGE", "DAMAGE", "WET", "SEAL_TAMPERED"]),
    remarks: optText("Description", 1000),
    photo_count: z.number().int().min(1, "Attach at least one photo of the delivered cargo"),
    signed: z.boolean().refine((v) => v, "The consignee must sign on the device"),
  })
  .refine((v) => v.condition === "GOOD" || v.remarks.length >= 10, { path: ["remarks"], message: "Describe the exception (at least 10 characters)" })

export function PodForm() {
  const trips = useMyTrips().filter((t) => t.status === "IN_TRANSIT" || t.status === "DISPATCHED")
  const q = useSearchParams().get("trip")
  const router = useRouter()
  const run = useRun()
  const { offline } = useOffline()
  const form = useZodForm(podSchema, { tripId: q ?? "", recipient_name: "", recipient_id: "", condition: "GOOD", remarks: "", photo_count: 0, signed: false })
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null)
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition((p) => setGeo({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setGeo(null), { timeout: 4000 })
  }, [])
  const [tripId, condition] = form.watch(["tripId", "condition"])
  const trip = trips.find((t) => t.id === (tripId || trips[0]?.id))
  if (!trip) return <EmptyState title="No trip to deliver">Start a dispatched trip first.</EmptyState>

  const submit = async (v: z.output<typeof podSchema>) => {
    const input = { recipient_name: v.recipient_name, recipient_id: v.recipient_id, condition: v.condition as Pod["condition"], remarks: v.condition === "GOOD" ? null : v.remarks, photo_count: v.photo_count, signed: v.signed, lat: geo?.lat, lng: geo?.lng }
    if (isOffline()) {
      enqueue({ clientId: clientId(), at: new Date().toISOString(), kind: "pod", label: `POD ${trip.trip_no}`, tripId: trip.id, input })
      toast.add({ title: "Saved on device", description: "The POD will sync automatically when you’re back online.", type: "success" })
      router.push("/field")
      return
    }
    const id = clientId()
    if (await run((p) => capturePod(trip.id, { ...input, clientId: id }, p), "POD captured — customer notified")) router.push("/field")
  }

  return (
    <>
    <PageHeader eyebrow="Field operations" title="Proof of delivery (e-POD)" description="Capture who received the cargo, its condition, photos and the consignee’s signature. Submitting delivers the trip and notifies the customer." actions={<OfflineToggle />} />
    <SyncBanner />
    <ZForm form={form} onSubmit={submit} className="max-w-2xl space-y-4">
      {offline && <div className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900"><CloudOffIcon className="size-4" /> You’re offline. The POD is stored on this phone and synced later; nothing is lost.</div>}
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <ZSelect name="tripId" label="Trip" options={trips.map((t) => ({ value: t.id, label: `${t.trip_no} · ${t.to}` }))} />
        <p className="text-xs text-muted-foreground">{trip.route} · <Mono>{trip.container_nos.join(", ")}</Mono></p>
        <ZInput name="recipient_name" label="Received by (name)" autoComplete="off" />
        <ZInput name="recipient_id" label="NID / staff ID" />
        <ZSelect name="condition" label="Cargo condition" options={CONDITIONS.map(([v, l]) => ({ value: v, label: l }))} />
        {condition !== "GOOD" && <ZTextarea name="remarks" label="Describe the exception (raises a claim)" />}
        <Controller
          control={form.control}
          name="photo_count"
          render={({ field, fieldState }) => (
            <div className="grid gap-1.5">
              <span className="text-xs font-medium">Photos of cargo<RequiredMark /></span>
              <label className={`flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed text-sm ${fieldState.error ? "border-destructive" : ""}`}>
                <CameraIcon className="size-4" /> {field.value ? `${field.value} photo(s) attached` : "Take or attach photos"}
                <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => field.onChange(e.target.files?.length ?? 0)} onBlur={field.onBlur} />
              </label>
              {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
            </div>
          )}
        />
        <Controller
          control={form.control}
          name="signed"
          render={({ field, fieldState }) => (
            <div className="grid gap-1.5">
              <span className="text-xs font-medium">Consignee signature<RequiredMark /></span>
              <SignaturePad onChange={(v) => field.onChange(v)} />
              {fieldState.error && <p role="alert" className="text-xs text-destructive">{fieldState.error.message}</p>}
            </div>
          )}
        />
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPinIcon className="size-3.5" /> {geo ? `Geotag ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}` : "Geotag from last GPS ping (device location unavailable)"}</p>
      </div>
      <ZSubmit>{offline ? "Save POD on device" : "Submit POD"}</ZSubmit>
    </ZForm>
    </>
  )
}
