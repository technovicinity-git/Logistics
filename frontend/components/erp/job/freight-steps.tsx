"use client"

/* Steps 8–10 on the job's Freight tab: stuffing → departure (B/L / AWB) → arrival (IGM). */
import { useFieldArray } from "react-hook-form"
import { AnchorIcon, PackageCheckIcon, PlusIcon, ShipIcon, Trash2Icon } from "lucide-react"
import { useDB, nowISO } from "@/lib/store"
import { addMilestone, confirmDeparture, recordArrival, recordStuffing } from "@/lib/freight"
import type { Job } from "@/lib/types"
import { useRun } from "@/components/erp/actions"
import { Can } from "@/components/erp/session"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit, FieldError } from "@/components/erp/rhf"
import { containerNo, count, isoDateTime, optText, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Section } from "../ui"

const CONTAINER_TYPES = ["20GP", "40GP", "40HC", "40RF"]

/** ISO time → value for <input type="datetime-local"> (local time). */
const toLocalInput = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
const hoursAgo = (h: number) => toLocalInput(new Date(new Date(nowISO()).getTime() - h * 3600e3).toISOString())
const notFuture = (v: string) => new Date(v).getTime() <= new Date(nowISO()).getTime() + 60e3

/** Which step form to show for the job's current stage (null when none applies). */
export function FreightNextStep({ job }: { job: Job }) {
  if (job.stage === "BOOKED") return <StuffingForm job={job} />
  if (job.stage === "STUFFED" && job.direction === "IMPORT") return <DepartureForm job={job} />
  if (job.stage === "IN_TRANSIT" && job.direction === "IMPORT") return <ArrivalForm job={job} />
  return null
}

/* ---------------- Step 8: stuffing ---------------- */

const stuffingSchema = z
  .object({
    sea: z.boolean(),
    containers: z.array(
      z.object({
        container_no: containerNo,
        type: z.enum(CONTAINER_TYPES as [string, ...string[]]),
        seal_no: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{5,15}$/, "Seal no.: 5–15 letters or digits"),
        gross_kg: count("VGM (kg)", 100, 32_500),
      }),
    ),
  })
  .superRefine((v, ctx) => {
    if (v.sea && v.containers.length === 0) ctx.addIssue({ code: "custom", path: ["containers"], message: "Add at least one container" })
    const seen = new Set<string>()
    v.containers.forEach((c, i) => {
      if (seen.has(c.container_no)) ctx.addIssue({ code: "custom", path: ["containers", i, "container_no"], message: "Same container entered twice" })
      seen.add(c.container_no)
      if (c.type.startsWith("20") && c.gross_kg > 30_480) ctx.addIssue({ code: "custom", path: ["containers", i, "gross_kg"], message: "Over 30,480 kg max gross for a 20′" })
    })
  })

function StuffingForm({ job }: { job: Job }) {
  const run = useRun()
  const sea = job.mode === "SEA_FCL" || job.mode === "SEA_LCL" || job.mode === "MULTIMODAL"
  const blank = { container_no: "", type: "20GP", seal_no: "", gross_kg: Number.NaN }
  const form = useZodForm(stuffingSchema, { sea, containers: sea ? [blank] : [] })
  const rows = useFieldArray({ control: form.control, name: "containers" })
  return (
    <Section title={sea ? "Stuffing, seal & VGM" : "Cargo handed over"} description={`Step 8 · ${sea ? "record each container, its seal and verified gross mass before the VGM cut-off" : "confirm the cargo was handed to the carrier"}.`}>
      <ZForm
        form={form}
        className="grid gap-3"
        onSubmit={(v) => run((p) => recordStuffing(job.id, v.containers, p), sea ? "Stuffing recorded · job moved to Stuffed" : "Hand-over recorded")}
      >
        {rows.fields.map((f, i) => (
          <div key={f.id} className="grid items-start gap-2 sm:grid-cols-[1.3fr_0.8fr_1fr_1fr_auto]">
            <ZInput name={`containers.${i}.container_no`} label={i === 0 ? "Container no." : undefined} placeholder="MSKU1234567" inputClassName="font-mono uppercase" aria-label="Container number" />
            <ZSelect name={`containers.${i}.type`} label={i === 0 ? "Type" : undefined} options={CONTAINER_TYPES.map((t) => ({ value: t, label: t }))} />
            <ZInput name={`containers.${i}.seal_no`} label={i === 0 ? "Seal no." : undefined} placeholder="BD1234567" inputClassName="font-mono uppercase" aria-label="Seal number" />
            <ZInput name={`containers.${i}.gross_kg`} label={i === 0 ? "VGM (kg)" : undefined} type="number" min={0} inputClassName="tabular" aria-label="Verified gross mass" />
            <Button type="button" variant="ghost" size="icon" className={i === 0 ? "mt-6" : ""} aria-label="Remove container" onClick={() => rows.remove(i)}><Trash2Icon /></Button>
          </div>
        ))}
        <FieldError name="containers" />
        <div className="flex flex-wrap gap-2">
          {sea && <Button type="button" variant="outline" size="sm" onClick={() => rows.append(blank)}><PlusIcon /> Add container</Button>}
          <Can cap="freight.booking.manage">
            <ZSubmit size="sm"><PackageCheckIcon /> {sea ? "Record stuffing" : "Confirm hand-over"}</ZSubmit>
          </Can>
        </div>
      </ZForm>
    </Section>
  )
}

/* ---------------- Step 9: departure + B/L / AWB ---------------- */

const departureSchema = (air: boolean) =>
  z.object({
    master_no: z.string().trim().toUpperCase().min(1, `${air ? "MAWB" : "MBL"} no. is required`).regex(air ? /^\d{3}-?\d{8}$/ : /^[A-Z0-9-]{6,25}$/, air ? "MAWB looks like 176-12345675" : "MBL no.: 6–25 letters or digits"),
    house_no: optText(air ? "HAWB" : "HBL", 25),
    departed_at: isoDateTime("Departure time").refine(notFuture, "Departure can’t be in the future"),
  })

function DepartureForm({ job }: { job: Job }) {
  const run = useRun()
  const db = useDB()
  const air = job.mode === "AIR"
  const b = db.bookings.find((x) => x.job_id === job.id)
  const etd = b?.etd && b.etd <= nowISO() ? toLocalInput(b.etd) : hoursAgo(1)
  const form = useZodForm(departureSchema(air), { master_no: "", house_no: "", departed_at: etd })
  return (
    <Section title={air ? "Flight departed · AWB" : "Vessel sailed · B/L"} description={`Step 9 · record the actual departure and the ${air ? "air waybill" : "bill of lading"} numbers. Pre-arrival funds can be requested next.`}>
      <ZForm form={form} className="grid gap-3 sm:grid-cols-3" onSubmit={(v) => run((p) => confirmDeparture(job.id, v, p), "Departure confirmed · job is In transit")}>
        <ZInput name="master_no" label={air ? "MAWB no." : "MBL no. (carrier)"} inputClassName="font-mono uppercase" placeholder={air ? "176-12345675" : "MAEU245678901"} />
        <ZInput name="house_no" label={air ? "HAWB no. (optional)" : "HBL no. (optional)"} inputClassName="font-mono uppercase" hint="Our house bill, if we issue one" />
        <ZInput name="departed_at" label="Actual departure (ATD)" type="datetime-local" />
        <div className="sm:col-span-3">
          <Can cap="freight.booking.manage">
            <ZSubmit size="sm"><ShipIcon /> Confirm departure</ZSubmit>
          </Can>
        </div>
      </ZForm>
    </Section>
  )
}

/* ---------------- Step 10: arrival + IGM ---------------- */

function ArrivalForm({ job }: { job: Job }) {
  const run = useRun()
  const schema = z
    .object({
      arrived_at: isoDateTime("Arrival time").refine(notFuture, "Arrival can’t be in the future"),
      igm_no: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,25}$/, "IGM no. looks like IGM-2026-5125"),
      igm_line: count("IGM line", 1, 99_999),
      igm_packages: count("Packages on IGM", 1, 10_000_000),
    })
    .refine((v) => !job.etd || new Date(v.arrived_at).toISOString() > job.etd, { path: ["arrived_at"], message: "Arrival must be after departure" })
  const form = useZodForm(schema, { arrived_at: toLocalInput(nowISO()), igm_no: "", igm_line: Number.NaN, igm_packages: job.packages })
  const pk = form.watch("igm_packages")
  return (
    <Section title={job.mode === "AIR" ? "Flight landed · IGM" : "Vessel berthed · IGM"} description="Step 10 · record the arrival and the import general manifest. This starts the 5-day GD clock and the free-time clocks.">
      <ZForm form={form} className="grid gap-3 sm:grid-cols-4" onSubmit={(v) => run((p) => recordArrival(job.id, v, p), "Arrival recorded · go to Customs to lodge the GD")}>
        <ZInput name="arrived_at" label="Actual arrival (ATA)" type="datetime-local" />
        <ZInput name="igm_no" label="IGM no." placeholder="IGM-2026-5125" inputClassName="font-mono uppercase" />
        <ZInput name="igm_line" label="IGM line" type="number" min={1} inputClassName="tabular" />
        <ZInput name="igm_packages" label="Packages on IGM" type="number" min={1} inputClassName="tabular" hint={`B/L says ${job.packages.toLocaleString("en-IN")}`} />
        {Number.isFinite(pk) && pk !== job.packages && (
          <p className="text-xs text-amber-700 sm:col-span-4 dark:text-amber-400">IGM and B/L packages differ — the GD will be blocked until the shipping line amends the IGM.</p>
        )}
        <div className="sm:col-span-4">
          <Can cap="freight.booking.manage">
            <ZSubmit size="sm"><AnchorIcon /> Record arrival</ZSubmit>
          </Can>
        </div>
      </ZForm>
    </Section>
  )
}

/* ---------------- Manual milestone (tracking page + job freight tab) ---------------- */

const MILESTONES: { code: string; type: "EQUIPMENT" | "TRANSPORT" | "SHIPMENT"; label: string }[] = [
  { code: "GTIN", type: "EQUIPMENT", label: "Gate-in at terminal" },
  { code: "LOAD", type: "EQUIPMENT", label: "Loaded on vessel / aircraft" },
  { code: "DEPA", type: "TRANSPORT", label: "Departed" },
  { code: "TRSH", type: "TRANSPORT", label: "Transshipment" },
  { code: "ARRI", type: "TRANSPORT", label: "Arrived / berthed" },
  { code: "DISC", type: "EQUIPMENT", label: "Discharged" },
  { code: "GTOT", type: "EQUIPMENT", label: "Gate-out from terminal" },
  { code: "DELAY", type: "SHIPMENT", label: "Delay / ETA change" },
  { code: "NOTE", type: "SHIPMENT", label: "Other update" },
]

const LOCODE_RE = /^[A-Z]{5}$/

export function MilestoneForm({ job }: { job: Job }) {
  const run = useRun()
  const db = useDB()
  const containers = db.containers.filter((c) => c.job_id === job.id)
  const booking = db.bookings.find((b) => b.job_id === job.id)
  const schema = z
    .object({
      code: z.string().min(1, "Choose a milestone"),
      description: z.string().trim().min(3, "Describe the milestone (at least 3 characters)").max(200, "At most 200 characters"),
      location: z.string().trim().toUpperCase().regex(LOCODE_RE, "UN/LOCODE is 5 letters, e.g. SGSIN"),
      event_time: isoDateTime("Event time").refine(notFuture, "Can’t be in the future"),
      container_no: z.string(),
      new_eta: z.string(),
    })
    .superRefine((v, ctx) => {
      if (v.code === "DELAY" && !v.new_eta) ctx.addIssue({ code: "custom", path: ["new_eta"], message: "Give the revised ETA" })
      if (v.new_eta && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v.new_eta)) ctx.addIssue({ code: "custom", path: ["new_eta"], message: "Pick the revised ETA" })
      if (v.new_eta && v.event_time && v.new_eta <= v.event_time) ctx.addIssue({ code: "custom", path: ["new_eta"], message: "Revised ETA must be after the event" })
    })
  const form = useZodForm(schema, { code: "", description: "", location: booking?.pol ?? job.origin, event_time: toLocalInput(nowISO()), container_no: "", new_eta: "" })
  const code = form.watch("code")
  if (!booking) return null
  return (
    <ZForm
      form={form}
      className="grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-2 lg:grid-cols-3"
      onSubmit={async (v) => {
        const m = MILESTONES.find((x) => x.code === v.code)!
        if (await run((p) => addMilestone(job.id, { ...v, event_type: m.type }, p), v.new_eta ? "Milestone added · new ETA pushed to the customer portal" : "Milestone added"))
          form.reset({ code: "", description: "", location: v.location, event_time: toLocalInput(nowISO()), container_no: "", new_eta: "" })
      }}
    >
      <ZSelect
        name="code"
        label="Milestone"
        placeholder="Choose…"
        options={MILESTONES.map((m) => ({ value: m.code, label: m.label }))}
        onValueChange={(c) => {
          const m = MILESTONES.find((x) => x.code === c)
          if (m && !form.getValues("description")) form.setValue("description", m.label)
        }}
      />
      <ZInput name="description" label="Description" placeholder="e.g. Departed Singapore — ETA revised +18h" className="lg:col-span-2" />
      <ZInput name="location" label="Location (UN/LOCODE)" inputClassName="font-mono uppercase" />
      <ZInput name="event_time" label="Event time" type="datetime-local" />
      {containers.length > 0 ? (
        <ZSelect name="container_no" label="Container (optional)" placeholder="Whole shipment" options={containers.map((c) => ({ value: c.container_no, label: c.container_no }))} />
      ) : <span />}
      <ZInput name="new_eta" label={code === "DELAY" ? "Revised ETA" : "Revised ETA (optional)"} type="datetime-local" hint="Updates the job and the customer portal" />
      <div className="flex items-end sm:col-span-2 lg:col-span-2">
        <Can cap="freight.booking.manage">
          <ZSubmit size="sm"><PlusIcon /> Add milestone</ZSubmit>
        </Can>
      </div>
    </ZForm>
  )
}
