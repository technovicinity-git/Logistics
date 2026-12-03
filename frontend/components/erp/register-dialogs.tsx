"use client"

/* "Add vehicle" (Fleet register) and "Add employee / driver" (HR) dialogs. */
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { createEmployee, createVehicle, terminateEmployee } from "@/lib/mgmt"
import type { Employee } from "@/lib/types"
import { labelize } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { bin, count, futureDate, isoDate, money, optText, orEmpty, pastDate, pick, positive, reason, text, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

/* ---------------- vehicle ---------------- */

const VEHICLE_TYPES = ["PRIME_MOVER", "TRUCK", "COVERED_VAN", "REEFER", "BARGE"] as const
/** BRTA plate, e.g. "Dhaka Metro-Ta 18-2290" or "Jashore-Ta 11-0457". */
const BRTA_RE = /^[A-Za-z]+(?: Metro)?-[A-Za-z]{1,4} \d{2}-\d{4}$/

const vehicleSchema = z
  .object({
    reg_no: text("Registration", 3, 60),
    type: z.enum(VEHICLE_TYPES),
    ownership: z.enum(["OWNED", "HIRED"]),
    vendor_id: z.string(),
    capacity_ton: positive("Capacity").max(2000, "Capacity looks too large"),
    brta_fitness_expiry: isoDate("BRTA fitness expiry"),
    tax_token_expiry: isoDate("Tax token expiry"),
    route_permit_expiry: isoDate("Route permit expiry"),
    insurance_expiry: isoDate("Insurance expiry"),
    linked_bin: orEmpty(bin),
    odometer_km: count("Odometer", 0, 3_000_000),
    next_service_km: count("Next service at", 1, 3_000_000),
    gps_device: optText("GPS device ID", 30),
  })
  .superRefine((v, ctx) => {
    const add = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message })
    if (v.type !== "BARGE" && !BRTA_RE.test(v.reg_no)) add("reg_no", "BRTA plate looks like Dhaka Metro-Ta 18-2290")
    if (v.ownership === "HIRED" && !v.vendor_id) add("vendor_id", "Choose the truck vendor")
    if (v.ownership === "OWNED" && !v.linked_bin) add("linked_bin", "Owned vehicles must be linked to the company BIN")
    if (v.next_service_km <= v.odometer_km) add("next_service_km", "Must be above the current odometer")
  })

export function VehicleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <VehicleForm onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function VehicleForm({ onClose }: { onClose: () => void }) {
  const db = useDB()
  const run = useRun()
  const vendors = db.parties.filter((p) => p.type === "TRUCK_VENDOR")
  const companyBin = reference.branches[0]?.bin_no ?? ""
  const form = useZodForm(vehicleSchema, {
    reg_no: "", type: "TRUCK", ownership: "OWNED", vendor_id: "", capacity_ton: Number.NaN,
    brta_fitness_expiry: "", tax_token_expiry: "", route_permit_expiry: "", insurance_expiry: "",
    linked_bin: companyBin, odometer_km: 0, next_service_km: 10_000, gps_device: "",
  })
  const ownership = form.watch("ownership")
  return (
    <>
      <DialogHeader>
        <DialogTitle>Add vehicle</DialogTitle>
        <DialogDescription>BRTA registration and the four documents that gate dispatch. A vehicle with any expired document is saved as Blocked.</DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (v) => {
          const ok = await run((p) => createVehicle({ ...v, vendor_id: v.vendor_id || null, linked_bin: v.linked_bin || null, gps_device: v.gps_device || null }, p).error, `${v.reg_no} added to the fleet`)
          if (ok) onClose()
        }}
      >
        <ZInput name="reg_no" label="Registration (BRTA plate)" placeholder="Dhaka Metro-Ta 18-2290" autoFocus />
        <ZSelect name="type" label="Type" options={VEHICLE_TYPES.map((t) => ({ value: t, label: labelize(t) }))} />
        <ZSelect name="ownership" label="Ownership" options={[{ value: "OWNED", label: "Owned" }, { value: "HIRED", label: "Hired from vendor" }]} />
        {ownership === "HIRED" ? (
          <ZSelect name="vendor_id" label="Truck vendor" placeholder="Choose…" options={vendors.map((x) => ({ value: x.id, label: x.name }))} />
        ) : (
          <ZInput name="linked_bin" label="Linked BIN" hint="000123456-0101" inputClassName="font-mono" />
        )}
        <ZInput name="capacity_ton" label="Capacity (tonnes)" type="number" min={0} step="any" inputClassName="tabular" />
        <ZInput name="gps_device" label="GPS device ID (optional)" inputClassName="font-mono" />
        <ZInput name="brta_fitness_expiry" label="BRTA fitness valid until" type="date" />
        <ZInput name="tax_token_expiry" label="Tax token valid until" type="date" />
        <ZInput name="route_permit_expiry" label="Route permit valid until" type="date" />
        <ZInput name="insurance_expiry" label="Insurance valid until" type="date" />
        <ZInput name="odometer_km" label="Odometer (km)" type="number" min={0} inputClassName="tabular" />
        <ZInput name="next_service_km" label="Next service at (km)" type="number" min={0} inputClassName="tabular" />
        <DialogFooter className="sm:col-span-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>Add vehicle</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}

/* ---------------- employee / driver ---------------- */

const DEPARTMENTS = ["Transport", "Operations", "Customs", "Freight", "Warehouse", "Finance", "Sales", "HR", "IT", "Management"]

const employeeSchema = z
  .object({
    type: z.enum(["DRIVER", "STAFF", "WAREHOUSE_LABOR"]),
    name: text("Full name", 3, 80),
    designation: text("Designation", 2, 80),
    department: pick("Department"),
    branch_id: pick("Branch"),
    join_date: pastDate("Join date"),
    gross_salary_bdt: money("Gross salary").gt(0, "Gross salary must be more than 0").max(2_000_000, "Gross salary looks too large"),
    bank_account: z.string().trim().regex(/^[0-9-]{6,24}$/, "Bank account: 6–24 digits (dashes allowed)"),
    licence_no: z.string().trim().toUpperCase(),
    licence_expiry: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "DRIVER") return
    if (!/^[A-Z]{2}\d{7,10}$/.test(v.licence_no)) ctx.addIssue({ code: "custom", path: ["licence_no"], message: "Licence no. looks like DK2038282 (2 letters + 7–10 digits)" })
    const r = futureDate("Licence expiry").safeParse(v.licence_expiry)
    if (!r.success) ctx.addIssue({ code: "custom", path: ["licence_expiry"], message: r.error.issues[0].message })
  })

type EmpType = "DRIVER" | "STAFF" | "WAREHOUSE_LABOR"
const EMP_TYPES: { value: EmpType; label: string }[] = [{ value: "DRIVER", label: "Driver" }, { value: "STAFF", label: "Staff" }, { value: "WAREHOUSE_LABOR", label: "Warehouse labour" }]

/** `types` limits the choice (Drivers page: only DRIVER; Employees page: STAFF + WAREHOUSE_LABOR). */
export function EmployeeDialog({ open, onOpenChange, types = ["DRIVER", "STAFF", "WAREHOUSE_LABOR"] }: { open: boolean; onOpenChange: (o: boolean) => void; types?: EmpType[] }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <EmployeeForm types={types} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function EmployeeForm({ types, onClose }: { types: EmpType[]; onClose: () => void }) {
  const defaultType = types[0]
  const run = useRun()
  const form = useZodForm(employeeSchema, {
    type: defaultType, name: "", designation: defaultType === "DRIVER" ? "Driver — Truck" : "", department: defaultType === "DRIVER" ? "Transport" : "",
    branch_id: reference.branches[0]?.id ?? "", join_date: "", gross_salary_bdt: Number.NaN, bank_account: "", licence_no: "", licence_expiry: "",
  })
  const type = form.watch("type")
  return (
    <>
      <DialogHeader>
        <DialogTitle>Add {type === "DRIVER" ? "driver" : "employee"}</DialogTitle>
        <DialogDescription>Drivers need a valid driving licence; an expired licence blocks dispatch. Biometric enrolment is done later at the branch device.</DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (v) => {
          const driver = v.type === "DRIVER"
          const ok = await run((p) => createEmployee({ ...v, licence_no: driver ? v.licence_no : null, licence_expiry: driver ? v.licence_expiry : null }, p).error, `${v.name} added`)
          if (ok) onClose()
        }}
      >
        {types.length > 1 ? (
          <ZSelect
            name="type"
            label="Employee type"
            options={EMP_TYPES.filter((t) => types.includes(t.value))}
            onValueChange={(t) => { if (t === "DRIVER" && !form.getValues("department")) form.setValue("department", "Transport") }}
          />
        ) : (
          <div className="grid content-start gap-1.5">
            <span className="text-xs font-medium">Employee type</span>
            <span className="flex h-8 items-center rounded-lg border bg-muted/40 px-2.5 text-sm">{EMP_TYPES.find((t) => t.value === types[0])?.label}</span>
          </div>
        )}
        <ZInput name="name" label="Full name" autoFocus />
        <ZInput name="designation" label="Designation" placeholder={type === "DRIVER" ? "Driver — Prime Mover" : "Freight Coordinator"} />
        <ZSelect name="department" label="Department" placeholder="Choose…" options={DEPARTMENTS.map((d) => ({ value: d, label: d }))} />
        <ZSelect name="branch_id" label="Branch" options={reference.branches.map((b) => ({ value: b.id, label: b.name }))} />
        <ZInput name="join_date" label="Join date" type="date" />
        <ZInput name="gross_salary_bdt" label="Gross salary (৳ / month)" type="number" min={0} inputClassName="tabular" />
        <ZInput name="bank_account" label="Bank account" inputClassName="font-mono" placeholder="4709-14487183" />
        {type === "DRIVER" && (
          <>
            <ZInput name="licence_no" label="Driving licence no." placeholder="DK2038282" inputClassName="font-mono uppercase" />
            <ZInput name="licence_expiry" label="Licence valid until" type="date" />
          </>
        )}
        <DialogFooter className="sm:col-span-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>Add {type === "DRIVER" ? "driver" : "employee"}</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}

/* ---------------- terminate ---------------- */

const terminateSchema = z.object({ reason: reason(10) })

export function TerminateDialog({ e, onClose }: { e: Employee | null; onClose: () => void }) {
  return (
    <Dialog open={!!e} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>{e && <TerminateForm key={e.id} e={e} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function TerminateForm({ e, onClose }: { e: Employee; onClose: () => void }) {
  const run = useRun()
  const form = useZodForm(terminateSchema, { reason: "" })
  return (
    <>
      <DialogHeader>
        <DialogTitle>Terminate {e.name}</DialogTitle>
        <DialogDescription>Their login is disabled and, under PDPA 2026, the biometric template is deleted. The deletion is logged in the audit trail. This can’t be undone.</DialogDescription>
      </DialogHeader>
      <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => terminateEmployee(e.id, v.reason, p), "Employee terminated · biometric template purged")) onClose() }}>
        <ZInput name="reason" label="Reason" placeholder="e.g. Resignation accepted, last day 30 Nov" autoFocus />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit variant="destructive">Terminate &amp; purge</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
