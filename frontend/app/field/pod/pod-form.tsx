"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { CameraIcon, CloudOffIcon, EraserIcon, MapPinIcon } from "lucide-react"
import { capturePod } from "@/lib/transport"
import { clientId, enqueue, isOffline, useOffline } from "@/lib/offline"
import type { Pod } from "@/lib/types"
import { EmptyState, Mono } from "@/components/erp/ui"
import { useRun } from "@/components/erp/actions"
import { Fld } from "@/components/erp/form"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select"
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

export function PodForm() {
  const trips = useMyTrips().filter((t) => t.status === "IN_TRANSIT" || t.status === "DISPATCHED")
  const q = useSearchParams().get("trip")
  const router = useRouter()
  const run = useRun()
  const { offline } = useOffline()
  const [tripId, setTripId] = useState(q ?? "")
  const [f, setF] = useState({ recipient_name: "", recipient_id: "", condition: "GOOD" as Pod["condition"], remarks: "" })
  const [photos, setPhotos] = useState(0)
  const [signed, setSigned] = useState(false)
  const [geo, setGeo] = useState<{ lat: number; lng: number } | null>(null)
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition((p) => setGeo({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setGeo(null), { timeout: 4000 })
  }, [])
  const trip = trips.find((t) => t.id === (tripId || trips[0]?.id))
  if (!trip) return <EmptyState title="No trip to deliver">Start a dispatched trip first.</EmptyState>

  const submit = async () => {
    const input = { ...f, remarks: f.remarks || null, photo_count: photos, signed, lat: geo?.lat, lng: geo?.lng }
    if (!signed || photos < 1) {
      toast.add({ title: !signed ? "Signature required" : "Photo required", description: !signed ? "The consignee must sign on the device." : "Attach at least one photo of the delivered cargo.", type: "error" })
      return
    }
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
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">Proof of delivery</h1>
      {offline && <div className="flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900"><CloudOffIcon className="size-4" /> You’re offline. The POD is stored on this phone and synced later; nothing is lost.</div>}
      <div className="space-y-3 rounded-xl border bg-card p-4">
        <Fld label="Trip">
          <NativeSelect className="w-full" value={trip.id} onChange={(e) => setTripId(e.target.value)}>
            {trips.map((t) => <NativeSelectOption key={t.id} value={t.id}>{t.trip_no} · {t.to}</NativeSelectOption>)}
          </NativeSelect>
        </Fld>
        <p className="text-xs text-muted-foreground">{trip.route} · <Mono>{trip.container_nos.join(", ")}</Mono></p>
        <Fld label="Received by (name)"><Input className="h-11" value={f.recipient_name} onChange={(e) => setF({ ...f, recipient_name: e.target.value })} autoComplete="off" /></Fld>
        <Fld label="NID / staff ID"><Input className="h-11" value={f.recipient_id} onChange={(e) => setF({ ...f, recipient_id: e.target.value })} inputMode="numeric" /></Fld>
        <Fld label="Cargo condition">
          <NativeSelect className="h-11 w-full" value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value as Pod["condition"] })}>
            {CONDITIONS.map(([v, l]) => <NativeSelectOption key={v} value={v}>{l}</NativeSelectOption>)}
          </NativeSelect>
        </Fld>
        {f.condition !== "GOOD" && <Fld label="Describe the exception (raises a claim)"><Textarea value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Fld>}
        <Fld label="Photos of cargo">
          <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed text-sm">
            <CameraIcon className="size-4" /> {photos ? `${photos} photo(s) attached` : "Take or attach photos"}
            <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={(e) => setPhotos(e.target.files?.length ?? 0)} />
          </label>
        </Fld>
        <Fld label="Consignee signature"><SignaturePad onChange={setSigned} /></Fld>
        <p className="flex items-center gap-1 text-xs text-muted-foreground"><MapPinIcon className="size-3.5" /> {geo ? `Geotag ${geo.lat.toFixed(4)}, ${geo.lng.toFixed(4)}` : "Geotag from last GPS ping (device location unavailable)"}</p>
      </div>
      <Button className="h-12 w-full text-base" onClick={submit}>{offline ? "Save POD on device" : "Submit POD"}</Button>
    </div>
  )
}
