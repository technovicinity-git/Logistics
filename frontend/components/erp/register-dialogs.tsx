"use client"

/* "Add vehicle" (Fleet register) and "Add employee / driver" (HR) dialogs. */
import { useDB } from "@/lib/store"
import { reference } from "@/lib/seed"
import { createEmployee, createVehicle, defaultRoleFor, terminateEmployee, updateEmployee } from "@/lib/mgmt"
import type { Employee } from "@/lib/types"
import { labelize } from "@/lib/format"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZInput, ZSelect, ZSubmit } from "@/components/erp/rhf"
import { bin, count, email, futureDate, isoDate, money, optText, orEmpty, pastDate, pick, positive, reason, text, z } from "@/lib/validation"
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
    linked_bin: "", odometer_km: Number.NaN, next_service_km: Number.NaN, gps_device: "",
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
          <ZInput name="linked_bin" label="Linked BIN" placeholder={companyBin || "000123456-0101"} inputClassName="font-mono" />
        )}
        <ZInput name="capacity_ton" label="Capacity (tonnes)" type="number" min={0} step="any" inputClassName="tabular" placeholder="e.g. 15" />
        <ZInput name="gps_device" label="GPS device ID (optional)" inputClassName="font-mono" />
        <ZInput name="brta_fitness_expiry" label="BRTA fitness valid until" type="date" />
        <ZInput name="tax_token_expiry" label="Tax token valid until" type="date" />
        <ZInput name="route_permit_expiry" label="Route permit valid until" type="date" />
        <ZInput name="insurance_expiry" label="Insurance valid until" type="date" />
        <ZInput name="odometer_km" label="Odometer (km)" type="number" min={0} inputClassName="tabular" placeholder="e.g. 45000" />
        <ZInput name="next_service_km" label="Next service at (km)" type="number" min={0} inputClassName="tabular" placeholder="e.g. 50000" />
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
    email,
    role_id: pick("System role"),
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
export function EmployeeDialog({ open, onOpenChange, types = ["DRIVER", "STAFF", "WAREHOUSE_LABOR"], employee = null }: { open: boolean; onOpenChange: (o: boolean) => void; types?: EmpType[]; employee?: Employee | null }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <EmployeeForm key={employee?.id ?? "new"} types={types} employee={employee} onClose={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function EmployeeForm({ types, employee, onClose }: { types: EmpType[]; employee: Employee | null; onClose: () => void }) {
  const defaultType = types[0]
  const run = useRun()
  const db = useDB()
  const editing = !!employee
  const linked = employee?.user_id ? db.users.find((u) => u.id === employee.user_id) : undefined
  const form = useZodForm(
    employeeSchema,
    employee
      ? {
          type: employee.type, name: employee.name, designation: employee.designation, department: employee.department, branch_id: employee.branch_id,
          join_date: employee.join_date.slice(0, 10), gross_salary_bdt: employee.gross_salary_bdt, bank_account: employee.bank_account,
          licence_no: employee.licence_no ?? "", licence_expiry: employee.licence_expiry?.slice(0, 10) ?? "",
          email: linked?.email ?? "", role_id: linked?.role_id ?? defaultRoleFor(employee.type),
        }
      : {
          type: defaultType, name: "", designation: "", department: defaultType === "DRIVER" ? "Transport" : "",
          branch_id: reference.branches[0]?.id ?? "", join_date: "", gross_salary_bdt: Number.NaN, bank_account: "", licence_no: "", licence_expiry: "",
          email: "", role_id: defaultRoleFor(defaultType),
        },
  )
  const type = form.watch("type")
  const noun = type === "DRIVER" ? "driver" : "employee"
  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? `Edit ${employee.name}` : `Add ${noun}`}</DialogTitle>
        <DialogDescription>
          {editing ? <>Employee no. <span className="font-mono">{employee.emp_no}</span> stays the same. Changes are written to the audit log.</> : "Drivers need a valid driving licence; an expired licence blocks dispatch."}
        </DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={async (v) => {
          const driver = v.type === "DRIVER"
          const { email: em, role_id, ...rest } = v
          const input = { ...rest, licence_no: driver ? v.licence_no : null, licence_expiry: driver ? v.licence_expiry : null }
          const acc = { email: em, role_id }
          const ok = await run(
            (p) => (employee ? updateEmployee(employee.id, input, acc, p) : createEmployee(input, acc, p).error),
            employee ? `${v.name} updated${linked ? "" : " · login account created"}` : `${v.name} added · login account created`,
          )
          if (ok) onClose()
        }}
      >
        {types.length > 1 ? (
          <ZSelect
            name="type"
            label="Employee type"
            options={EMP_TYPES.filter((t) => types.includes(t.value))}
            onValueChange={(t) => {
              if (t === "DRIVER" && !form.getValues("department")) form.setValue("department", "Transport")
              if (!editing) form.setValue("role_id", defaultRoleFor(t as EmpType))
            }}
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
        <fieldset className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-1 text-xs font-semibold">Login account (Users &amp; scopes)</legend>
          <ZInput name="email" label="Work email" type="email" placeholder="name@company.com" />
          <ZSelect name="role_id" label="System role" options={reference.roles.filter((r) => !r.id.startsWith("portal_")).map((r) => ({ value: r.id, label: r.name }))} />
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {editing && linked
              ? "Name, title, email and role are kept in step with the user account."
              : "A user account is created with this email and role. What they can open is set on Administration → Permissions."}
          </p>
        </fieldset>
        <DialogFooter className="sm:col-span-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit>{editing ? "Save changes" : `Add ${noun}`}</ZSubmit>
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
        <DialogDescription>Their login is disabled and they drop off payroll. The termination is logged in the audit trail. This can’t be undone.</DialogDescription>
      </DialogHeader>
      <ZForm form={form} className="grid gap-4" onSubmit={async (v) => { if (await run((p) => terminateEmployee(e.id, v.reason, p), "Employee terminated")) onClose() }}>
        <ZInput name="reason" label="Reason" placeholder="e.g. Resignation accepted, last day 30 Nov" autoFocus />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <ZSubmit variant="destructive">Terminate</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
