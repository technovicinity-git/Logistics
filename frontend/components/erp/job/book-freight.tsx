"use client"

/* Step 7: request carrier space for a job whose documents are verified, with the cut-offs. */
import { SendIcon } from "lucide-react"
import { useDB } from "@/lib/store"
import { DEMO_NOW } from "@/lib/clock"
import { requestBooking } from "@/lib/freight"
import type { Job } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { count, isoDateTime, optText, orEmpty, pick, z } from "@/lib/validation"
import { Section } from "../ui"

const LOCODE = z.string().trim().toUpperCase().regex(/^[A-Z]{5}$/, "UN/LOCODE is 5 letters, e.g. CNSHA")

/** A datetime-local value (local time), `days` from the demo clock at `hour`:00. */
const at = (days: number, hour = 10) => {
  const d = new Date(DEMO_NOW)
  d.setDate(d.getDate() + days)
  d.setHours(hour, 0, 0, 0)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

const schema = z
  .object({
    sea: z.boolean(),
    air: z.boolean(),
    carrier_id: pick("Carrier"),
    vessel: optText("Vessel", 60),
    voyage: optText("Voyage", 20),
    flight_no: optText("Flight no.", 12),
    pol: LOCODE,
    pod: LOCODE,
    etd: isoDateTime("ETD"),
    eta: isoDateTime("ETA"),
    si: orEmpty(isoDateTime("SI cut-off")),
    vgm: orEmpty(isoDateTime("VGM cut-off")),
    gate_in: orEmpty(isoDateTime("Gate-in cut-off")),
    freight_terms: z.enum(["PREPAID", "COLLECT"]),
    free_days: count("Free days", 0, 60),
  })
  .superRefine((v, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
    if (v.pol === v.pod) add("pod", "POD must differ from POL")
    if (v.eta && v.etd && v.eta <= v.etd) add("eta", "ETA must be after ETD")
    if (v.etd && v.etd <= at(0, 0)) add("etd", "ETD must be in the future")
    if (v.air) {
      if (!/^[A-Z0-9]{2}\s?\d{1,4}[A-Z]?$/i.test(v.flight_no)) add("flight_no", "Flight no. looks like EK 585")
    } else if (v.sea) {
      if (v.vessel.length < 2) add("vessel", "Vessel name is required")
      if (!v.voyage) add("voyage", "Voyage is required")
      for (const [k, label] of [["si", "SI"], ["vgm", "VGM"], ["gate_in", "Gate-in"]] as const) {
        if (!v[k]) add(k, `${label} cut-off is required`)
        else if (v.etd && v[k] >= v.etd) add(k, `${label} cut-off must be before ETD`)
      }
      if (v.si && v.vgm && v.vgm < v.si) add("vgm", "VGM is usually on or after the SI cut-off")
    }
  })

export function BookFreight({ job }: { job: Job }) {
  const db = useDB()
  const run = useRun()
  const sea = job.mode === "SEA_FCL" || job.mode === "SEA_LCL" || job.mode === "MULTIMODAL"
  const air = job.mode === "AIR"
  const carrierType = air ? "AIRLINE" : sea ? "SHIPPING_LINE" : "TRUCK_VENDOR"
  const carriers = db.parties.filter((p) => p.type === carrierType).sort((a, b) => a.name.localeCompare(b.name))
  const form = useZodForm(
    schema,
    {
      sea, air, carrier_id: job.carrier_id ?? "", vessel: "", voyage: "", flight_no: "",
      pol: "", pod: "",
      etd: "", eta: "",
      si: "", vgm: "", gate_in: "",
      freight_terms: job.direction === "IMPORT" ? "COLLECT" : "PREPAID",
      free_days: sea ? Number.NaN : 0,
    },
  )

  return (
    <Section title="Book freight" description="Step 7 · request space with the carrier and record the cut-offs. Confirm it when the carrier sends the booking confirmation.">
      <ZForm
        form={form}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(v) =>
          run(
            (p) =>
              requestBooking(job.id, {
                carrier_id: v.carrier_id, vessel: v.vessel, voyage: v.voyage, flight_no: v.flight_no.toUpperCase(),
                pol: v.pol, pod: v.pod, etd: v.etd, eta: v.eta,
                cutoffs: sea ? { si: v.si, vgm: v.vgm, gate_in: v.gate_in } : null,
                freight_terms: v.freight_terms, free_days: sea ? v.free_days : null,
              }, p),
            "Booking requested — confirm it when the carrier replies",
          )
        }
      >
        <ZSelect name="carrier_id" label={air ? "Airline" : sea ? "Shipping line" : "Carrier"} placeholder="Choose…" options={carriers.map((c) => ({ value: c.id, label: c.name }))} className="sm:col-span-2" />
        {air ? (
          <ZInput name="flight_no" label="Flight no." placeholder="EK 585" inputClassName="font-mono uppercase" />
        ) : sea ? (
          <>
            <ZInput name="vessel" label="Vessel" placeholder="MAERSK SEMARANG" inputClassName="uppercase" />
            <ZInput name="voyage" label="Voyage" placeholder="248W" inputClassName="font-mono uppercase" />
          </>
        ) : null}
        <ZInput name="pol" label="POL (loading)" inputClassName="font-mono uppercase" placeholder={`e.g. ${job.origin}`} />
        <ZInput name="pod" label="POD (discharge)" inputClassName="font-mono uppercase" placeholder={`e.g. ${job.destination}`} />
        <ZInput name="etd" label="ETD" type="datetime-local" />
        <ZInput name="eta" label="ETA" type="datetime-local" />
        {sea && (
          <>
            <ZInput name="si" label="SI cut-off" hint="Shipping instruction" type="datetime-local" />
            <ZInput name="vgm" label="VGM cut-off" hint="Verified gross mass" type="datetime-local" />
            <ZInput name="gate_in" label="Gate-in (CY) cut-off" hint="Last time to reach the yard" type="datetime-local" />
            <ZInput name="free_days" label="Free days at destination" type="number" min={0} inputClassName="tabular" placeholder="e.g. 14" />
          </>
        )}
        <ZSelect name="freight_terms" label="Freight terms" options={[{ value: "PREPAID", label: "Prepaid" }, { value: "COLLECT", label: "Collect" }]} />
        <div className="flex items-end sm:col-span-2 lg:col-span-4">
          <Can cap="freight.booking.manage">
            <ZSubmit><SendIcon /> Request booking</ZSubmit>
          </Can>
        </div>
      </ZForm>
    </Section>
  )
}
