/* Domain types mirroring the SRS §5 schemas (auth_rbac, master, crm, jobs,
 * freight, customs, transport, wms, finance, fleet_hr, audit). Field names
 * follow the DRF snake_case payloads so the demo JSON can later be swapped
 * for generated OpenAPI types without renaming. */

export type ID = string
export type ISODate = string
export type Direction = "IMPORT" | "EXPORT"
export type Mode = "SEA_FCL" | "SEA_LCL" | "AIR" | "LAND" | "MULTIMODAL"
export type ServiceLine = "FREIGHT" | "CNF" | "TRANSPORT" | "WAREHOUSING" | "BONDED_WAREHOUSING"
export type ImporterClass = "COMMERCIAL" | "MANUFACTURER" | "BONDED_EOU" | "FTZ" | "SRO_EXEMPT"
export type ModuleKey = "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8"

export interface Branch { id: ID; code: string; name: string; city: string; address: string; bin_no: string; mushak_prefix: string }
export interface Port { code: string; name: string; short: string; type: "SEA" | "ICD" | "LAND" | "AIR"; operator: string; customs_office_code: string; customs_office: string; free_days: number; free_hours: number | null; branch: string; blocked_equipment?: string[] }
export interface Location { locode: string; name: string; country: string }
export interface PermitAgency { code: string; name: string; typical: string }
export interface HsTariff { id: ID; hs_code: string; description: string; cd: number; rd: number; sd: number; vat: number; ait: number; permits: string[]; sro: string | null; valid_from: string; valid_to: string; min_value_usd_per_kg: number | null }
export interface AtRate { importer_class: ImporterClass; rate: number; valid_from: string; valid_to: string; note: string }
export interface FxRate { currency: string; rate_bdt: number; type: "CUSTOMS" | "BANK"; valid_from: string; valid_to: string | null }
export interface VatServiceCode { code: string; description: string; vat_rate: number; vds_applicable: boolean; valid_from: string; valid_to: string | null }
export interface PortSlab { from_day: number; to_day: number | null; usd_20?: number; usd_40?: number; usd_per_kg?: number }
export interface PortTariff { port_code: string; clock: "PORT"; free_days: number; free_hours?: number; basis: string; slabs: PortSlab[]; penal_multiplier: number; penal_after_day: number | null; waivers: { ref: string; effect: string; from: string; to: string }[]; escalation_pct_annual: number; export_discount_pct?: number }

export interface LineDetention { carrier_id: ID; carrier: string; dry_free_days: number; reefer_free_days: number; basis: string; slabs: PortSlab[]; reefer_multiplier: number; valid_from: string; valid_to: string }

export type PartyType = "CUSTOMER" | "SHIPPING_LINE" | "AIRLINE" | "TRUCK_VENDOR" | "CFS" | "OVERSEAS_AGENT" | "INSURER" | "LABOR"
export interface Party {
  id: ID; code: string; type: PartyType; name: string; branch_id: ID; contact_person: string | null; phone: string; email: string; address: string
  bin_no: string; tin_no: string; irc_no: string | null; erc_no: string | null; trade_licence_no: string | null; trade_licence_expiry: string | null
  importer_class: ImporterClass | null; aeo_status: boolean; bonded: boolean; credit_limit_bdt: number | null; payment_terms_days: number
  aging_stop_days: number | null; tier: "A" | "B" | "C" | null; credit_risk_notes: string | null; key: string; since: string
}

export interface Role { id: string; name: string; class: "INTERNAL" | "PORTAL"; mfa_required: boolean; margin_view: string; modules: Record<ModuleKey, string>; capabilities: string[] }
export interface User {
  id: ID; name: string; email: string; title: string; role_id: string; account_class: "INTERNAL" | "PORTAL"; branch_ids: ID[]; port_codes: string[]
  service_lines: ServiceLine[]; warehouse_ids: ID[]; party_id: ID | null; max_approval_amount_bdt: number; mfa_enabled: boolean; status: string
  valid_from: ISODate; valid_until: ISODate | null; last_login_at: ISODate; demo_order: number
}
/** Admin-assigned page access for one user: page href → allowed actions. */
export type PageAction = "view" | "create" | "update" | "delete" | "approve" | "export"
export interface PagePermission { user_id: ID; pages: Record<string, PageAction[]>; updated_by: ID; updated_at: ISODate }
export interface SodRule { id: string; maker: string; checker: string; guard: string; entity: string }
export interface Delegation { id: ID; delegator_id: ID; delegate_id: ID; scope: string; valid_from: ISODate; valid_until: ISODate; status: string; reason: string }

export interface ProcessStep { step: number; phase: number; name: string; activities: string; owner: string; output: string; module: ModuleKey }
export interface Phase { phase: number; name: string; steps: [number, number]; module: ModuleKey }
export interface GoldenTest { id: string; name: string; input: { fob: number; freight: number; insurance: number; fx: number; rates: DutyRates }; expected: Record<string, number> }

export interface RateCard { id: ID; vendor_id: ID; type: string; origin: string; destination: string; unit: string; currency: string; rate: number; surcharges: { code: string; amount: number }[]; free_days: number | null; valid_from: string; valid_to: string }
export type InquiryStatus = "NEW" | "COSTING" | "QUOTED" | "WON" | "LOST"
export interface Inquiry {
  id: ID; inq_no: string; customer_id: ID | null; lead_name: string | null; branch_id: ID; direction: Direction; mode: Mode; incoterm: string; origin: string; destination: string
  commodity: string; hs_code: string; packages: number; gross_weight_kg: number; net_weight_kg: number; volume_cbm: number; volumetric_weight_kg: number | null
  chargeable_weight_kg: number | null; containers: { type: string; count: number }[]; warehousing: boolean; bonded: boolean; cargo_value_usd: number
  status: InquiryStatus; created_by: ID; created_at: ISODate; notes: string | null; quotation_id?: ID | null
  lost_reason?: string | null; lost_at?: ISODate | null; lost_by?: ID | null
}
export interface CostLine { id: ID; category: string; description: string; vendor_id: ID | null; buy_currency: string; buy_amount: number; fx_rate: number; buy_bdt: number; sell_bdt: number; is_reimbursable: boolean; service_code: string | null }
export interface CostSheet {
  id: ID; cs_no: string; inquiry_id: ID; version: number; lines: CostLine[]; total_buy_bdt: number; total_sell_bdt: number; margin_bdt: number; margin_pct: number; min_margin_pct: number
  status: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "FROZEN" | "REJECTED"; created_by: ID; created_at: ISODate; approved_by: ID | null; approved_at: ISODate | null; fx_rate_usd: number; approval_reason?: string | null
}
export interface Quotation {
  id: ID; qt_no: string; inquiry_id: ID; cost_sheet_id: ID; customer_id: ID | null; version: number; valid_until: string; payment_terms: string; vat_mode: "EXCLUSIVE" | "INCLUSIVE"
  free_time_days: number | null; reimbursable_estimate_bdt: number; service_fee_bdt: number; vat_bdt: number; total_bdt: number
  status: "DRAFT" | "SENT" | "NEGOTIATION" | "WON" | "LOST" | "EXPIRED"; sent_at: ISODate | null; decided_at: ISODate | null; work_order_no: string | null; created_by: ID; credit_gate?: "PASSED" | "BLOCKED" | "OVERRIDDEN"
}

export type JobStage = "OPENED" | "DOCS_PENDING" | "DOCS_VERIFIED" | "BOOKED" | "STUFFED" | "IN_TRANSIT" | "ARRIVED" | "GD_FILED" | "ASSESSED" | "DUTY_PAID" | "RELEASED" | "SHIPPED" | "IN_DELIVERY" | "DELIVERED" | "BILLED" | "CLOSED"
export interface Job {
  id: ID; job_no: string; direction: Direction; mode: Mode; branch_id: ID; customer_id: ID; inquiry_id: ID; quotation_id: ID; cost_sheet_id: ID; work_order_no: string | null
  incoterm: string; origin: string; destination: string; port_code: string; commodity: string; hs_code: string; packages: number; gross_weight_kg: number; volume_cbm: number
  chargeable_weight_kg: number | null; cargo_value_usd: number; freight_usd: number; insurance_usd: number; importer_class: ImporterClass; service_lines: ServiceLine[]
  bonded: boolean; enable_warehousing: boolean; stage: JobStage; step: number; status: "ACTIVE" | "CLOSED"; discrepancy_open: boolean; carrier_id: ID | null
  transport_doc_no: string | null; transport_doc_type: "BL" | "AWB" | "TRUCK_CHALLAN"; etd: ISODate | null; eta: ISODate | null; landed_at: ISODate | null
  assigned: { ops: ID; docs: ID; cnf: ID; transport: ID; accounts: ID; sales: ID }; opened_at: ISODate; opened_by: ID; closed_at: ISODate | null
  golden_case: string | null; legal_hold: boolean; tags: string[]
}
/** One earlier upload of a checklist document (kept when a new version replaces it). */
export interface DocVersion { version: number; file_name: string; size_kb: number | null; sha256: string | null; scan_status: JobDocument["scan_status"]; uploaded_by: ID | null; uploaded_at: ISODate | null }
export interface JobDocument { history?: DocVersion[]; id: ID; job_id: ID; doc_type: string; version: number; file_name: string | null; size_kb: number | null; sha256: string | null; scan_status: "CLEAN" | "PENDING" | "INFECTED" | null; asycuda_code: string; status: "RECEIVED" | "MISSING" | "VERIFIED"; uploaded_by: ID | null; uploaded_at: ISODate | null }
export interface VerificationField { field: string; lc: string; invoice: string; packing_list: string; transport_doc: string; match: boolean }
/** Result of checking one document during cross-verification. */
export interface DocCheck { doc_type: string; label: string; ok: boolean; reason: string | null }
export interface DocumentVerification { doc_checks?: DocCheck[]; id: ID; job_id: ID; fields: VerificationField[]; result: "PASSED" | "DISCREPANCY_OPEN" | "WAIVED"; discrepancy_count: number; verified_by: ID; verified_at: ISODate; waiver_reason: string | null; waived_by: ID | null }
export interface BswPermit { id: ID; job_id: ID; agency: string; permit_type: string; bsw_app_id: string; submitted_at: ISODate; status: "SUBMITTED" | "QUERY" | "APPROVED" | "REJECTED"; queries: { at: ISODate; from: string; text: string }[]; approved_at: ISODate | null; valid_from: string | null; valid_to: string | null; asycuda_transmitted: boolean }

export interface Booking {
  id: ID; job_id: ID; carrier_id: ID | null; booking_ref: string | null; vessel: string | null; voyage: string | null; flight_no: string | null; pol: string; pod: string; etd: ISODate | null; eta: ISODate | null
  cutoffs: { si: ISODate; vgm: ISODate; gate_in: ISODate } | null; freight_terms: "PREPAID" | "COLLECT"; free_days: number | null; status: "REQUESTED" | "CONFIRMED" | "SAILED" | "ARRIVED"
  mbl_no: string | null; hbl_no: string | null; mawb_no: string | null; hawb_no: string | null; consolidation: string | null
}
export interface Container {
  container_no: string; job_id: ID; type: string; seal_no: string; gross_kg: number; carrier_id: ID | null; port_code: string; landed_at: ISODate | null; gate_out_at: ISODate | null
  empty_returned_at: ISODate | null; depot: string | null; status: string; negotiated_free_days: number | null; line_free_days: number; deposit_bdt: number
}
export interface TrackingEvent { id: ID; job_id: ID; container_no: string | null; event_type: "EQUIPMENT" | "TRANSPORT" | "SHIPMENT"; code: string; description: string; location: string; event_time: ISODate; source: "DCSA" | "IATA" | "MANUAL" }
export interface ArrivalNotice { id: ID; job_id: ID; received_at: ISODate | null; igm_no: string | null; igm_line: number | null; igm_packages: number | null; bl_packages: number; consignee_bin_match: boolean | null; igm_amendment_needed: boolean; do_checklist: string[]; prearrival_fund: { duty_est_bdt: number; do_charges_bdt: number; terminal_charges_bdt: number; total_bdt: number; status: "NOT_REQUESTED" | "REQUESTED" | "DEPOSITED"; requested_at: ISODate | null } }

export interface DutyRates { cd: number; rd: number; sd: number; vat: number; at: number; ait: number }
export interface DutyResult { cif_bdt: number; av_bdt: number; cd: number; rd: number; sd: number; vat: number; at: number; ait: number; total: number; tti_pct: number }
export interface Declaration {
  id: ID; job_id: ID; gd_type: string; customs_office_code: string; customs_office: string; declarant_code: string; reg_year: number; c_number: string; cpc: string
  lane: "BLUE" | "GREEN" | "YELLOW" | "RED"; status: "DRAFT" | "LODGED" | "ASSESSED" | "PAID" | "RELEASED"; unloaded_at: ISODate | null; filing_deadline: ISODate | null; lodged_at: ISODate
  assessed_at: ISODate | null; ooc_at: ISODate | null; items: { line: number; hs_code: string; description: string; packages: number; gross_kg: number; value_usd: number }[]
  cif: { fob_usd: number; freight_usd: number; insurance_usd: number; insurance_notional: boolean; fx: number }; duty: DutyResult | null; importer_class: ImporterClass
  queries: { at: ISODate; by: string; text: string; response: string | null }[]; provisional: boolean; provisional_due: string | null; advance_ruling_ref: string | null
  bsw_clp_codes: string[]; delivery_order: { do_no: string; issued_at: ISODate; valid_until: ISODate; charges_bdt: number } | null; asycuda_ack: string
}
export interface DutyPayment {
  id: ID; dp_no: string; job_id: ID; declaration_id: ID; amount_bdt: number; method: "RTGS" | "A_CHALLAN" | "PAY_ORDER"; bank: string; rtgs_ref: string | null; notification_mobile: string
  bundle: { customs_office_code: string; reg_year: number; reg_number: string; declarant_code: string; assessed_amount: number; mobile: string }
  requested_by: ID; requested_at: ISODate; approved_by: ID | null; approved_at: ISODate | null; status: "REQUESTED" | "APPROVED" | "PAID" | "REJECTED"; gl_posted: boolean; interest_accrued_bdt: number
}
export interface GatePass { id: ID; gp_no: string; job_id: ID; port_code: string; container_nos: string[]; issued_at: ISODate; gate_out_at: ISODate | null; port_bill_bdt: number; equipment: string; status: "ISSUED" | "USED"; captured_offline: boolean }

export interface Vehicle { id: ID; reg_no: string; type: string; ownership: "OWNED" | "HIRED"; vendor_id: ID | null; capacity_ton: number; brta_fitness_expiry: string; tax_token_expiry: string; route_permit_expiry: string; insurance_expiry: string; linked_bin: string | null; odometer_km: number; last_service_km: number; next_service_km: number; fuel_kmpl: number | null; fuel_anomaly: boolean; status: "AVAILABLE" | "BLOCKED" | "IN_MAINTENANCE"; gps_device: string | null }
export interface MaintenanceLog { id: ID; vehicle_id: ID; date: string; type: string; odometer_km: number; cost_bdt: number; workshop: string; notes: string | null }
export interface FuelLog { id: ID; vehicle_id: ID; date: string; litres: number; amount_bdt: number; km_since_last: number; kmpl: number }
export interface Employee { id: ID; emp_no: string; name: string; designation: string; department: string; branch_id: ID; type: "STAFF" | "DRIVER" | "WAREHOUSE_LABOR"; user_id: ID | null; join_date: string; gross_salary_bdt: number; bank_account: string; status: "ACTIVE" | "TERMINATED"; licence_no: string | null; licence_expiry: string | null; attendance: { present: number; leave: number; absent: number }; biometric_enrolled: boolean; biometric_purge_at: ISODate | null }
export interface PayrollRun { id: ID; period: string; status: "PENDING_APPROVAL" | "APPROVED" | "DISBURSED"; lines: { employee_id: ID; basic_gross: number; trip_allowance: number; incentive: number; gross: number; tds: number; net: number; overtime?: number; unpaid_deduction?: number; loan_deduction?: number; reimbursement?: number }[]; totals: { gross: number; tds: number; net: number }; prepared_by: ID; approved_by: ID | null; disbursed_at: ISODate | null }

export interface Trip {
  id: ID; trip_no: string; job_ids: ID[]; container_nos: string[]; vehicle_id: ID | null; driver_id: ID | null; from: string; to: string; route: string; load_type: "FTL" | "PTL" | "MULTI_DROP"
  scheduled_start: ISODate; scheduled_end: ISODate; agreed_eta: ISODate; status: "PLANNED" | "DISPATCHED" | "IN_TRANSIT" | "DELIVERED" | "CANCELLED"; challan_no: string | null; gate_pass_no: string | null
  seal_no: string | null; packages: number; gross_kg: number; driver_advance_bdt: number; advance_settled: boolean; alerts: { at: ISODate; type: string; text: string }[]
  checkins: { at: ISODate; location: string; lat: number; lng: number }[]; delivered_at: ISODate | null
}
export interface TripExpense { id: ID; trip_id: ID; category: string; amount_bdt: number; voucher_photo: boolean; note: string | null; submitted_by: ID; submitted_at: ISODate; status: "SUBMITTED" | "APPROVED" | "REJECTED"; approved_by: ID | null }
export interface Pod { id: ID; trip_id: ID; job_id: ID; recipient_name: string | null; recipient_id: string; signed: boolean; arrival_at: ISODate; unloaded_at: ISODate; lat: number; lng: number; condition: "GOOD" | "SHORTAGE" | "DAMAGE" | "WET" | "SEAL_TAMPERED"; remarks: string | null; photo_count: number; on_time: boolean; captured_offline: boolean }
export interface EmptyReturn { id: ID; job_id: ID; container_no: string; depot: string | null; eir_no: string | null; returned_at: ISODate | null; deposit_bdt: number; deposit_status: "HELD" | "REFUND_PENDING" | "REFUNDED" | "DEDUCTED"; deduction_bdt: number }

export interface Warehouse { id: ID; code: string; name: string; type: "GENERAL" | "SBW" | "GBW"; branch_id: ID; address: string; capacity_sqft: number; capacity_cbm: number; pallet_slots: number; occupied_slots: number; bond_licence_no: string | null; bond_licence_expiry: string | null; compliance: { area_ok: boolean; lease_until: string; guarantee_limit_bdt: number | null; machinery_notice_due: string | null; ownership_change_notice_due: string | null; audited_years: number | null }; customers: string[] }
export interface InventoryLot { id: ID; warehouse_id: ID; customer_id: ID; sku: string; description: string; lot_no: string; qty_on_hand: number; uom: string; bin: string; is_bonded: boolean; received_at: ISODate; expiry_date: string | null; status: "AVAILABLE" | "QUARANTINE" | "RESERVED" }
export interface Grn { id: ID; grn_no: string; warehouse_id: ID; job_id: ID; customer_id: ID; received_at: ISODate; reference: string; lines: { sku: string; description: string; expected: number; received: number; uom: string; lot_no: string; expiry: string | null; bin: string; damage: string | null }[]; status: string; received_by: ID }
export interface UdUp { id: ID; customer_id: ID; type: "UD" | "UP"; ref_no: string; issued_by: string; material: string; authorized_qty: number; utilized_qty: number; uom: string; valid_until: string; export_lc: string }
export interface BondEntry { id: ID; warehouse_id: ID; customer_id: ID; entry_type: string; ref_doc: string; ud_up_ref: string; material: string; qty: number; uom: string; date: ISODate; balance_after: number; recorded_by: ID }
export interface CycleCount { id: ID; cc_no: string; warehouse_id: ID; scheduled_on: string; blind: boolean; status: "SCHEDULED" | "WRITE_OFF_PENDING" | "RECONCILED"; lines: { lot_id: ID; system_qty: number; counted_qty: number }[]; counted_by: ID | null; approvals: { warehouse_mgr: ID | null; compliance: ID | null; management: ID | null }; reason: string | null }
export interface DeliveryNote { id: ID; dn_no: string; warehouse_id: ID; customer_id: ID; lines: { sku: string; qty: number; uom: string }[]; dispatched_at: ISODate | null; trip_id: ID | null; docs: string[]; status: string }

export interface JobCostLine { category: string; estimated_bdt: number; actual_bdt: number; status: "OK" | "OVERRUN_PENDING_APPROVAL" | "APPROVED"; approved_by: ID | null }
export interface JobCost { job_id: ID; lines: JobCostLine[]; revenue_estimate_bdt: number; close_requested_by: ID | null; close_requested_at: ISODate | null }
export interface InvoiceLineA { description: string; amount: number; receipt_ref: string }
export interface InvoiceLineB { description: string; service_code: string; amount: number; vat_rate: number; vat: number }
export interface Invoice {
  id: ID; inv_no: string; job_id: ID; customer_id: ID; branch_id: ID; status: "DRAFT" | "FINALIZED"; mushak_serial: string | null; issued_at: ISODate | null; due_date: string | null
  vat_mode: "EXCLUSIVE" | "INCLUSIVE"; section_a: InvoiceLineA[]; section_b: InvoiceLineB[]; totals: { reimbursable: number; service: number; vat: number; grand: number }
  vds_applicable: boolean; buyer_bin: string; paid_bdt: number; created_by: ID; created_at: ISODate; finalized_by: ID | null; pdf_archived: boolean; note?: string
  /** Net effect of approved credit (−) / debit (+) notes (FR-FIN-005). */
  adjust_bdt?: number; supply_at?: ISODate | null
}
export interface CreditNote { id: ID; cn_no: string; type: "CREDIT" | "DEBIT"; invoice_id: ID; amount_bdt: number; vat_bdt: number; reason: string; status: "PENDING_APPROVAL" | "APPROVED" | "REJECTED"; requested_by: ID; requested_at: ISODate; approved_by: ID | null }
export interface MoneyReceipt { id: ID; mr_no: string; customer_id: ID; invoice_ids: ID[]; amount_bdt: number; method: string; reference: string; received_at: ISODate; vds_certificate: string | null; tds_certificate: string | null; created_by: ID; type?: "JOB_ADVANCE"; job_id?: ID | null }
export interface VendorBill { id: ID; bill_no: string; vendor_id: ID; vendor_ref: string; job_id: ID; trip_ids: ID[]; description: string; amount_bdt: number; tds_bdt: number; vds_bdt: number; net_payable_bdt: number; match: { rate_card: boolean; execution: boolean; bill: boolean }; status: "RECEIVED" | "VERIFIED" | "APPROVED" | "PAID" | "REJECTED"; prepared_by: ID; prepared_at: ISODate; approved_by: ID | null; voucher_no: string | null; received_at: ISODate }
export interface Claim { id: ID; claim_no: string; job_id: ID; type: string; source: string; claimed_bdt: number; recovered_bdt: number; counterparty: string; status: string; opened_at: ISODate; limitation_date: string; survey_report: string; correspondence: number }
export interface Feedback { id: ID; job_id: ID; customer_id: ID; csat: number; nps: number; root_cause: string | null; comment: string; submitted_at: ISODate; channel: string; capa: { action: string; owner_id: ID; due: string; status: string } | null }
export interface CompanyLicence { id: ID; type: string; name: string; number: string; authority: string; branch_id: ID; issued_on: string; expiry_date: string | null; status: "VALID" | "EXPIRING" | "EXPIRED"; document: boolean }
export interface ComplianceFiling { id: ID; type: string; name: string; period: string; due_date: string; filed_at: ISODate | null; status: string; note?: string }
export interface AuditEvent { id: ID; at: ISODate; actor_id: ID; delegator_id: ID | null; action: string; entity: string; entity_ref: string; ip_address: string; correlation_id: string; reason_code: string | null; before: unknown; after: unknown }
export interface SecurityEvent { id: ID; at: ISODate; user_id: ID | null; type: string; detail: string; ip_address: string }
export interface StorageRate { warehouse_type: string; basis: string; rate_bdt: number }

export interface Meta { generated_for: string; now: ISODate; timezone: string; disclaimer: string }
