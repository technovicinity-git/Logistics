import type { LucideIcon } from "lucide-react"
import {
  BookOpenCheckIcon,
  LayoutDashboardIcon, CheckCheckIcon, MessageSquareQuoteIcon, CalculatorIcon, FileTextIcon, UsersIcon, TagsIcon,
  FolderOpenIcon, FileCheck2Icon, BadgeCheckIcon, ShipIcon, RadarIcon, AnchorIcon, LandmarkIcon, ScrollTextIcon, BanknoteIcon,
  TimerIcon, DoorOpenIcon, TruckIcon, ReceiptIcon, PackageCheckIcon, ContainerIcon, WarehouseIcon, PackagePlusIcon, BoxesIcon,
  BookLockIcon, ListChecksIcon, CoinsIcon, FileSpreadsheetIcon, HandCoinsIcon, WalletIcon, ShieldAlertIcon, LockKeyholeIcon,
  BarChart3Icon, CarFrontIcon, SmartphoneIcon, PenLineIcon, HandshakeIcon, IdCardIcon, SteeringWheelIcon, SettingsIcon, CalendarCheckIcon, PlaneTakeoffIcon, ClockIcon, BadgeDollarSignIcon, ReceiptTextIcon, LaptopIcon, StarIcon, FileUserIcon, ShieldCheckIcon, SmileIcon,
} from "lucide-react"
import type { ModuleKey } from "@/lib/types"

export interface NavItem {
  title: string
  href: string
  icon: LucideIcon
  cap?: string | string[]
  steps?: string
}
export interface NavGroup {
  label: string
  /** Icon shown on the group's dropdown header (and alone when the sidebar is collapsed). */
  icon: LucideIcon
  /** Heading the group sits under: Commercial, Operations, Back office, Administration. */
  section?: string
  module?: ModuleKey
  /** Show the items directly instead of inside a dropdown (Overview, Administration). */
  flat?: boolean
  items: NavItem[]
}

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    icon: LayoutDashboardIcon,
    flat: true,
    items: [
      { title: "Dashboard", href: "/", icon: LayoutDashboardIcon },
      { title: "Approvals inbox", href: "/approvals", icon: CheckCheckIcon },
    ],
  },
  {
    label: "Sales & CRM",
    icon: MessageSquareQuoteIcon,
    section: "Commercial",
    module: "M1",
    items: [
      { title: "Inquiries", href: "/crm/inquiries", icon: MessageSquareQuoteIcon, cap: "crm.inquiry.view", steps: "Step 1" },
      { title: "Cost sheets", href: "/crm/cost-sheets", icon: CalculatorIcon, cap: "crm.cost_sheet.view", steps: "Step 2" },
      { title: "Quotations", href: "/crm/quotations", icon: FileTextIcon, cap: "crm.quotation.view", steps: "Step 3" },
      { title: "Rate cards", href: "/crm/rate-cards", icon: TagsIcon, cap: "crm.rate_card.view" },
    ],
  },
  {
    label: "Customers",
    icon: UsersIcon,
    section: "Commercial",
    items: [
      { title: "Customers & KYC", href: "/crm/customers", icon: UsersIcon, cap: "crm.customer.view" },
      { title: "Receivables & receipts", href: "/finance/receivables", icon: HandCoinsIcon, cap: "finance.ar.view", steps: "Step 28" },
      { title: "Claims & disputes", href: "/finance/claims", icon: ShieldAlertIcon, cap: ["finance.claim.manage", "finance.invoice.view"], steps: "Step 30" },
      { title: "Customer feedback", href: "/feedback", icon: SmileIcon, cap: "feedback.view", steps: "Step 35" },
      { title: "Customer portal (view as)", href: "/portal", icon: HandshakeIcon, cap: "portal.home" },
    ],
  },
  {
    label: "Jobs & documents",
    icon: FolderOpenIcon,
    section: "Operations",
    module: "M2",
    items: [
      { title: "Job files", href: "/jobs", icon: FolderOpenIcon, cap: "jobs.job.view", steps: "Step 4" },
      { title: "Document verification", href: "/jobs/documents", icon: FileCheck2Icon, cap: "jobs.job.view", steps: "Steps 5–6" },
      { title: "BSW permits", href: "/jobs/permits", icon: BadgeCheckIcon, cap: "jobs.job.view", steps: "Step 6" },
    ],
  },
  {
    label: "Freight",
    icon: ShipIcon,
    section: "Operations",
    module: "M3",
    items: [
      { title: "Bookings & B/L", href: "/freight/bookings", icon: ShipIcon, cap: "freight.view", steps: "Steps 7–8" },
      { title: "Shipment tracking", href: "/freight/tracking", icon: RadarIcon, cap: "freight.view", steps: "Step 9" },
      { title: "Arrivals & pre-arrival funds", href: "/freight/arrivals", icon: AnchorIcon, cap: "freight.view", steps: "Step 10" },
    ],
  },
  {
    label: "Customs & port",
    icon: LandmarkIcon,
    section: "Operations",
    module: "M4",
    items: [
      { title: "Duty calculator", href: "/customs/duty-calculator", icon: LandmarkIcon, cap: "customs.duty_calc.use", steps: "Step 11" },
      { title: "Goods declarations", href: "/customs/declarations", icon: ScrollTextIcon, cap: "customs.view", steps: "Steps 12–13" },
      { title: "Duty payments (RTGS)", href: "/customs/duty-payments", icon: BanknoteIcon, cap: "customs.view", steps: "Step 14" },
      { title: "Demurrage & detention", href: "/customs/demurrage", icon: TimerIcon, cap: "customs.demurrage.view", steps: "Step 16" },
      { title: "Release, DO & gate pass", href: "/customs/gate-passes", icon: DoorOpenIcon, cap: "customs.view", steps: "Steps 15–16" },
    ],
  },
  {
    label: "Transport",
    icon: TruckIcon,
    section: "Operations",
    module: "M5",
    items: [
      { title: "Dispatch board", href: "/transport/trips", icon: TruckIcon, cap: "transport.view", steps: "Steps 17–18" },
      { title: "Trip expenses", href: "/transport/expenses", icon: ReceiptIcon, cap: "transport.view", steps: "Step 19" },
      { title: "Proof of delivery", href: "/transport/pods", icon: PackageCheckIcon, cap: ["transport.view", "transport.pod.view"], steps: "Steps 20–21" },
      { title: "Empty returns & deposits", href: "/transport/empty-returns", icon: ContainerIcon, cap: "transport.view", steps: "Step 22" },
    ],
  },
  {
    label: "Field operations",
    icon: SmartphoneIcon,
    section: "Operations",
    items: [
      { title: "Driver trips", href: "/field", icon: SmartphoneIcon, cap: "field.pod" },
      { title: "Capture e-POD", href: "/field/pod", icon: PenLineIcon, cap: "field.pod" },
      { title: "Add trip expense", href: "/field/trip-expense", icon: HandCoinsIcon, cap: "field.trip_expense" },
      { title: "Port gate-out", href: "/field/port-gate", icon: DoorOpenIcon, cap: ["field.port_gate", "customs.gate_pass.manage"] },
    ],
  },
  {
    label: "Warehouse",
    icon: WarehouseIcon,
    section: "Operations",
    module: "M6",
    items: [
      { title: "Warehouses", href: "/warehouse", icon: WarehouseIcon, cap: "wms.view", steps: "Steps 23–25" },
      { title: "Goods receipts (GRN)", href: "/warehouse/grn", icon: PackagePlusIcon, cap: "wms.view", steps: "Step 23" },
      { title: "Inventory", href: "/warehouse/inventory", icon: BoxesIcon, cap: "wms.view", steps: "Step 24" },
      { title: "Bond register & UD/UP", href: "/warehouse/bond", icon: BookLockIcon, cap: ["wms.bond.view", "wms.view"], steps: "Step 24" },
      { title: "Cycle counts", href: "/warehouse/cycle-counts", icon: ListChecksIcon, cap: "wms.view", steps: "Step 24" },
    ],
  },
  {
    label: "Finance",
    icon: CoinsIcon,
    section: "Back office",
    module: "M7",
    items: [
      { title: "Job costing", href: "/finance/job-costing", icon: CoinsIcon, cap: "finance.job_cost.view", steps: "Step 26" },
      { title: "Invoices (Mushak 6.3)", href: "/finance/invoices", icon: FileSpreadsheetIcon, cap: "finance.invoice.view", steps: "Step 27" },
      { title: "Payables & vouchers", href: "/finance/payables", icon: WalletIcon, cap: "finance.ap.view", steps: "Step 29" },
      { title: "General ledger", href: "/finance/ledger", icon: BookOpenCheckIcon, cap: ["finance.ar.view", "finance.ap.view"], steps: "Step 29" },
      { title: "Job closing gate", href: "/finance/closing", icon: LockKeyholeIcon, cap: ["finance.job.close", "finance.job.close_request", "finance.job_cost.view"], steps: "Step 30" },
    ],
  },
  {
    label: "HRM",
    icon: IdCardIcon,
    section: "Back office",
    items: [
      { title: "Employees", href: "/hr/employees", icon: UsersIcon, cap: "hr.view" },
      { title: "Drivers", href: "/hr/drivers", icon: SteeringWheelIcon, cap: "hr.view" },
      { title: "Attendance & holidays", href: "/hr/attendance", icon: CalendarCheckIcon, cap: "hr.view" },
      { title: "Leaves", href: "/hr/leaves", icon: PlaneTakeoffIcon, cap: "hr.view" },
      { title: "Overtime", href: "/hr/overtime", icon: ClockIcon, cap: "hr.view" },
      { title: "Salaries", href: "/hr/salaries", icon: BadgeDollarSignIcon, cap: "hr.view" },
      { title: "Payroll", href: "/hr", icon: IdCardIcon, cap: "hr.view", steps: "Step 33" },
      { title: "Expense claims", href: "/hr/expenses", icon: ReceiptTextIcon, cap: "hr.view" },
      { title: "Loans & advances", href: "/hr/loans", icon: LandmarkIcon, cap: "hr.view" },
      { title: "Company assets", href: "/hr/assets", icon: LaptopIcon, cap: "hr.view" },
      { title: "Performance", href: "/hr/performance", icon: StarIcon, cap: "hr.view" },
      { title: "Employee documents", href: "/hr/documents", icon: FileUserIcon, cap: "hr.view" },
    ],
  },
  {
    label: "Management",
    icon: BarChart3Icon,
    section: "Back office",
    module: "M8",
    items: [
      { title: "MIS & KPIs", href: "/mis", icon: BarChart3Icon, cap: "mis.dashboard.view", steps: "Step 31" },
      { title: "Fleet register", href: "/fleet", icon: CarFrontIcon, cap: "fleet.view", steps: "Step 32" },
      { title: "Compliance vault", href: "/compliance", icon: ShieldCheckIcon, cap: "compliance.view", steps: "Step 34" },
    ],
  },
  {
    label: "Administration",
    icon: SettingsIcon,
    section: "Administration",
    flat: true,
    items: [
      { title: "Settings", href: "/admin/settings", icon: SettingsIcon, cap: "rbac.role.view" },
    ],
  },
]
