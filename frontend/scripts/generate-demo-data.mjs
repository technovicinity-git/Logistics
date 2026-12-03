#!/usr/bin/env node
/**
 * Deterministic demo-data generator for the Logistics ERP frontend.
 *
 *   node scripts/generate-demo-data.mjs      → writes data/*.json
 *
 * Every record is fictional. Company names, people, vessel names, tariff
 * rates and port slabs are DEMO values chosen to exercise the SRS
 * (SRS-LOG-ERP-BD-2026-001) workflows. They are not statutory figures.
 *
 * The seed is fixed, so re-running produces identical files. "Today" is
 * pinned to 2026-12-02 10:00 BST (the SRS baseline date).
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
mkdirSync(OUT, { recursive: true });

/* ------------------------------------------------------------------ */
/* helpers                                                              */
/* ------------------------------------------------------------------ */
let seed = 20261202;
function rnd() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const r2 = (n) => Math.round(n * 100) / 100;
const pad = (n, w = 4) => String(n).padStart(w, "0");
function uuid() {
  const h = "0123456789abcdef";
  let s = "";
  for (let i = 0; i < 32; i++) s += h[Math.floor(rnd() * 16)];
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-4${s.slice(13, 16)}-${"89ab"[Math.floor(rnd() * 4)]}${s.slice(17, 20)}-${s.slice(20, 32)}`;
}
const sha = (x) => createHash("sha256").update(String(x)).digest("hex");

const NOW = Date.UTC(2026, 11, 2, 4, 0, 0); // 2026-12-02 10:00 BST (UTC+6)
const HOUR = 3600000;
const DAY = 24 * HOUR;
/** ISO timestamp `days` from now (fractional allowed), optional hour shift. */
const at = (days, hours = 0) => new Date(NOW + days * DAY + hours * HOUR).toISOString();
const dateOnly = (days) => at(days).slice(0, 10);

/* Events that already happened can't be later than the demo clock: clamp them to just before NOW.
 * Planned/validity fields (eta, valid_until, due…) are left alone. */
const HISTORY = new Set(["lodged_at", "assessed_at", "ooc_at", "requested_at", "approved_at", "received_at", "submitted_at", "uploaded_at", "verified_at", "gate_out_at", "delivered_at", "decided_at", "sent_at", "created_at", "arrival_at", "unloaded_at", "event_time", "returned_at", "prepared_at", "opened_at"]);
const ISO_RE = /^\d{4}-\d\d-\d\dT/;
function clampHistory(o, key = "") {
  if (Array.isArray(o)) return o.map((x) => clampHistory(x, key));
  if (o && typeof o === "object") return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, clampHistory(v, k)]));
  if (typeof o === "string" && HISTORY.has(key) && ISO_RE.test(o)) {
    const t = Date.parse(o);
    // keep ordering among clamped events: later originals land closer to NOW
    if (t > NOW) return new Date(NOW - 90 * 60_000 + Math.min(70 * 60_000, (t - NOW) / 200)).toISOString();
  }
  return o;
}

function write(name, data) {
  data = clampHistory(data);
  writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 2) + "\n");
  console.log(`  data/${name}.json  (${Array.isArray(data) ? data.length + " rows" : "object"})`);
}

/** ISO 6346 container number with a valid check digit. */
function iso6346(owner, serial) {
  const code = `${owner}U${serial}`;
  const map = {};
  let v = 10;
  for (const ch of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
    if (v % 11 === 0) v++;
    map[ch] = v++;
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = code[i];
    sum += (/\d/.test(c) ? Number(c) : map[c]) * 2 ** i;
  }
  return code + ((sum % 11) % 10);
}

/* Exact six-layer duty engine (mirrors lib/duty.ts). BigInt, half-up. */
const B = (n) => BigInt(n);
const divHalfUp = (a, b) => (a * B(2) + b) / (B(2) * b);
const bp = (pct) => B(Math.round(pct * 100));
function duty({ fob, freight, insurance, fx, rates }) {
  const cents = B(Math.round((fob + freight + insurance) * 100));
  const fxMicro = B(Math.round(fx * 1e6));
  const cif = divHalfUp(cents * fxMicro, B(1000000)); // paisa
  const av = cif + divHalfUp(cif * B(100), B(10000)); // +1 % landing charge
  const cd = divHalfUp(av * bp(rates.cd), B(10000));
  const rd = divHalfUp(av * bp(rates.rd), B(10000));
  const sd = divHalfUp((av + cd + rd) * bp(rates.sd), B(10000));
  const vatBase = av + cd + rd + sd;
  const vat = divHalfUp(vatBase * bp(rates.vat), B(10000));
  const atx = divHalfUp(vatBase * bp(rates.at), B(10000));
  const ait = divHalfUp(av * bp(rates.ait), B(10000));
  const total = cd + rd + sd + vat + atx + ait;
  const toBdt = (p) => Number(p) / 100;
  return {
    cif_bdt: toBdt(cif), av_bdt: toBdt(av), cd: toBdt(cd), rd: toBdt(rd), sd: toBdt(sd),
    vat: toBdt(vat), at: toBdt(atx), ait: toBdt(ait), total: toBdt(total),
    tti_pct: Math.round((Number(total) / Number(av)) * 10000) / 100,
  };
}

/* ------------------------------------------------------------------ */
/* master data                                                          */
/* ------------------------------------------------------------------ */
const branches = [
  { id: uuid(), code: "DHK", name: "Dhaka Head Office", city: "Dhaka", address: "House 14, Road 7, Motijheel C/A, Dhaka 1000", bin_no: "000123456-0101", mushak_prefix: "DHK" },
  { id: uuid(), code: "CTG", name: "Chattogram Branch", city: "Chattogram", address: "Level 5, Agrabad Commercial Area, Chattogram 4100", bin_no: "000123456-0202", mushak_prefix: "CTG" },
  { id: uuid(), code: "BNP", name: "Benapole Branch", city: "Jashore", address: "Port Road, Benapole, Jashore 7431", bin_no: "000123456-0303", mushak_prefix: "BNP" },
];
const br = Object.fromEntries(branches.map((b) => [b.code, b]));

const ports = [
  { code: "BDCGP", name: "Chattogram Port", short: "Chattogram", type: "SEA", operator: "Chittagong Port Authority (CPA)", customs_office_code: "301", customs_office: "Custom House, Chattogram", free_days: 4, free_hours: null, branch: "CTG" },
  { code: "BDKICD", name: "Kamalapur ICD, Dhaka", short: "Kamalapur ICD", type: "ICD", operator: "Chittagong Port Authority (CPA)", customs_office_code: "101", customs_office: "Custom House, Dhaka (ICD)", free_days: 4, free_hours: null, branch: "DHK", blocked_equipment: ["20RF", "40RF", "45HC"] },
  { code: "BDBEN", name: "Benapole Land Port", short: "Benapole", type: "LAND", operator: "Bangladesh Land Port Authority (BLPA)", customs_office_code: "601", customs_office: "Custom House, Benapole", free_days: 3, free_hours: null, branch: "BNP" },
  { code: "BDDAC", name: "HSIA Cargo Village, Dhaka", short: "Dhaka Airport", type: "AIR", operator: "Cargo Village operator (HSIA)", customs_office_code: "101", customs_office: "Custom House, Dhaka (Air)", free_days: 0, free_hours: 30, branch: "DHK" },
  { code: "BDMGL", name: "Mongla Port", short: "Mongla", type: "SEA", operator: "Mongla Port Authority", customs_office_code: "401", customs_office: "Custom House, Mongla", free_days: 4, free_hours: null, branch: "CTG" },
];

const locations = [
  ["CNSHA", "Shanghai", "China"], ["CNTSN", "Tianjin", "China"], ["CNNGB", "Ningbo", "China"],
  ["CNCAN", "Guangzhou", "China"], ["CNTAO", "Qingdao", "China"], ["HKHKG", "Hong Kong", "Hong Kong"],
  ["SGSIN", "Singapore", "Singapore"], ["MYPKG", "Port Klang", "Malaysia"], ["INBOM", "Mumbai", "India"],
  ["INNSA", "Nhava Sheva", "India"], ["INCCU", "Kolkata (Petrapole)", "India"], ["DEHAM", "Hamburg", "Germany"],
  ["NLRTM", "Rotterdam", "Netherlands"], ["ESBCN", "Barcelona", "Spain"], ["GBLHR", "London Heathrow", "United Kingdom"],
  ["USNYC", "New York", "United States"], ["AUMEL", "Melbourne", "Australia"], ["NZAKL", "Auckland", "New Zealand"],
  ["SAJED", "Jeddah", "Saudi Arabia"], ["BRSSZ", "Santos", "Brazil"],
  ...ports.map((p) => [p.code, p.name, "Bangladesh"]),
].map(([locode, name, country]) => ({ locode, name, country }));

const permitAgencies = [
  { code: "BSTI", name: "Bangladesh Standards and Testing Institution", typical: "Import/quality certificate (mandatory product list)" },
  { code: "DGDA", name: "Directorate General of Drug Administration", typical: "Block List / Indent approval / Form 10A" },
  { code: "DOE", name: "Department of Environment", typical: "Environmental clearance" },
  { code: "DAE", name: "Department of Agricultural Extension (Plant Quarantine)", typical: "Phytosanitary import permit / release" },
  { code: "EPB", name: "Export Promotion Bureau", typical: "Certificate of Origin (GSP / non-preferential)" },
  { code: "BEZA", name: "Bangladesh Economic Zones Authority", typical: "Import permit for EZ units" },
  { code: "BEPZA", name: "Bangladesh Export Processing Zones Authority", typical: "Import/export permit for EPZ units" },
  { code: "DOEX", name: "Department of Explosives", typical: "Licence for hazardous / explosive goods" },
];

// DEMO tariff rows — illustrative rates, not the NBR schedule.
const hsTariffs = [
  { hs_code: "85166000", description: "Electric ovens, cookers and cooking plates", cd: 25, rd: 5, sd: 20, vat: 15, ait: 5, permits: ["BSTI"] },
  { hs_code: "72085100", description: "Flat-rolled iron/steel plates, hot-rolled, >10 mm", cd: 5, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "61091000", description: "T-shirts, singlets, knitted, of cotton", cd: 25, rd: 3, sd: 45, vat: 15, ait: 5, permits: ["EPB"] },
  { hs_code: "61102000", description: "Jerseys, pullovers, knitted, of cotton", cd: 25, rd: 3, sd: 45, vat: 15, ait: 5, permits: ["EPB"] },
  { hs_code: "62034200", description: "Men's trousers of cotton, woven", cd: 25, rd: 3, sd: 45, vat: 15, ait: 5, permits: ["EPB"] },
  { hs_code: "61046200", description: "Women's trousers, knitted, of cotton", cd: 25, rd: 3, sd: 45, vat: 15, ait: 5, permits: ["EPB"] },
  { hs_code: "63079000", description: "Made-up textile articles, other", cd: 25, rd: 3, sd: 45, vat: 15, ait: 5, permits: ["EPB"] },
  { hs_code: "30049099", description: "Medicaments in measured doses, other", cd: 10, rd: 0, sd: 0, vat: 15, ait: 5, permits: ["DGDA"] },
  { hs_code: "29420000", description: "Other organic compounds (pharma API)", cd: 5, rd: 0, sd: 0, vat: 15, ait: 5, permits: ["DGDA"] },
  { hs_code: "08081000", description: "Apples, fresh", cd: 25, rd: 20, sd: 0, vat: 15, ait: 5, permits: ["DAE"] },
  { hs_code: "07031019", description: "Onions, fresh or chilled, other", cd: 5, rd: 0, sd: 0, vat: 0, ait: 5, permits: ["DAE"] },
  { hs_code: "85176200", description: "Machines for reception/transmission of data (network equipment)", cd: 10, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "55095300", description: "Polyester yarn mixed with cotton", cd: 10, rd: 3, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "87089900", description: "Parts and accessories of motor vehicles, other", cd: 25, rd: 3, sd: 20, vat: 15, ait: 5, permits: [] },
  { hs_code: "21069099", description: "Food preparations n.e.s.", cd: 25, rd: 3, sd: 20, vat: 15, ait: 5, permits: ["BSTI"] },
  { hs_code: "39011000", description: "Polyethylene, specific gravity < 0.94, primary form", cd: 5, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "85414300", description: "Photovoltaic cells assembled in modules (solar panels)", cd: 0, rd: 0, sd: 0, vat: 0, ait: 0, permits: [], sro: "SRO 141-Law/2026 (renewable energy exemption — demo ref)" },
  { hs_code: "84713010", description: "Portable digital data processing machines (laptops)", cd: 5, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "17019900", description: "Cane or beet sugar, refined, other", cd: 15, rd: 30, sd: 0, vat: 15, ait: 5, permits: ["BSTI"] },
  { hs_code: "04021000", description: "Milk powder, fat ≤ 1.5 %", cd: 25, rd: 10, sd: 0, vat: 15, ait: 5, permits: ["BSTI"] },
  { hs_code: "84483900", description: "Parts and accessories of textile machinery", cd: 1, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "85177900", description: "Parts of telephone/communication apparatus", cd: 10, rd: 0, sd: 0, vat: 15, ait: 5, permits: [] },
  { hs_code: "40111000", description: "New pneumatic rubber tyres, for motor cars", cd: 25, rd: 3, sd: 20, vat: 15, ait: 5, permits: [] },
].map((t) => ({ id: uuid(), ...t, sro: t.sro ?? null, valid_from: "2026-07-01", valid_to: "2027-06-30", min_value_usd_per_kg: null }));
const tariffBy = Object.fromEntries(hsTariffs.map((t) => [t.hs_code, t]));

const atRates = [
  { importer_class: "COMMERCIAL", rate: 7.5, valid_from: "2026-07-01", valid_to: "2027-06-30", note: "Standard commercial imports (demo)" },
  { importer_class: "MANUFACTURER", rate: 2, valid_from: "2026-07-01", valid_to: "2027-06-30", note: "Manufacturing inputs (demo)" },
  { importer_class: "BONDED_EOU", rate: 0, valid_from: "2026-07-01", valid_to: "2027-06-30", note: "Bonded export-oriented units, under bond" },
  { importer_class: "FTZ", rate: 0, valid_from: "2026-07-01", valid_to: "2027-06-30", note: "Free trade zone units" },
  { importer_class: "SRO_EXEMPT", rate: 0, valid_from: "2026-07-01", valid_to: "2027-06-30", note: "Exempted by SRO" },
];
const atFor = (cls) => atRates.find((a) => a.importer_class === cls).rate;

const fxRates = [
  { currency: "USD", rate_bdt: 122.0, type: "CUSTOMS", valid_from: "2026-11-27", valid_to: null },
  { currency: "EUR", rate_bdt: 132.45, type: "CUSTOMS", valid_from: "2026-11-27", valid_to: null },
  { currency: "CNY", rate_bdt: 16.92, type: "CUSTOMS", valid_from: "2026-11-27", valid_to: null },
  { currency: "INR", rate_bdt: 1.452, type: "CUSTOMS", valid_from: "2026-11-27", valid_to: null },
  { currency: "SGD", rate_bdt: 91.2, type: "CUSTOMS", valid_from: "2026-11-27", valid_to: null },
  { currency: "USD", rate_bdt: 122.35, type: "BANK", valid_from: "2026-12-01", valid_to: null },
  { currency: "EUR", rate_bdt: 132.9, type: "BANK", valid_from: "2026-12-01", valid_to: null },
];
const FX = 122.0;

const vatServiceCodes = [
  { code: "S015.10", description: "Freight forwarders", vat_rate: 15, vds_applicable: true, valid_from: "2026-07-01", valid_to: null },
  { code: "S015.20", description: "C&F agency", vat_rate: 15, vds_applicable: true, valid_from: "2026-07-01", valid_to: null },
  { code: "S048.00", description: "Transport contractors", vat_rate: 15, vds_applicable: true, valid_from: "2026-07-01", valid_to: null },
  { code: "S005.20", description: "Port services", vat_rate: 15, vds_applicable: false, valid_from: "2026-07-01", valid_to: null },
  { code: "WH-STOR", description: "Storage / warehousing (configure NBR code)", vat_rate: 15, vds_applicable: true, valid_from: "2026-07-01", valid_to: null },
];

// DEMO port storage-rent slabs and line detention schedules (USD per day per container).
const portTariffs = [
  {
    port_code: "BDCGP", clock: "PORT", free_days: 4, basis: "calendar days from common landing",
    slabs: [ { from_day: 1, to_day: 7, usd_20: 6, usd_40: 12 }, { from_day: 8, to_day: 14, usd_20: 12, usd_40: 24 }, { from_day: 15, to_day: null, usd_20: 24, usd_40: 48 } ],
    penal_multiplier: 4, penal_after_day: 30,
    waivers: [{ ref: "CPA Board Decision No. 20350", effect: "4x penal rent suspended", from: "2026-12-01", to: "2027-02-28" }],
    escalation_pct_annual: 0,
  },
  {
    port_code: "BDKICD", clock: "PORT", free_days: 4, basis: "calendar days from landing at ICD",
    slabs: [ { from_day: 1, to_day: 7, usd_20: 6, usd_40: 12 }, { from_day: 8, to_day: 14, usd_20: 12, usd_40: 24 }, { from_day: 15, to_day: null, usd_20: 24, usd_40: 48 } ],
    penal_multiplier: 4, penal_after_day: 30,
    waivers: [{ ref: "CPA Board Decision No. 20350", effect: "4x penal rent suspended", from: "2026-12-01", to: "2027-02-28" }],
    escalation_pct_annual: 0,
  },
  {
    port_code: "BDBEN", clock: "PORT", free_days: 3, basis: "calendar days, per truck / ton",
    slabs: [ { from_day: 1, to_day: 21, usd_20: 3, usd_40: 5 }, { from_day: 22, to_day: 50, usd_20: 6, usd_40: 10 }, { from_day: 51, to_day: null, usd_20: 9, usd_40: 15 } ],
    penal_multiplier: 1, penal_after_day: null, export_discount_pct: 10, escalation_pct_annual: 5,
    waivers: [],
  },
  {
    port_code: "BDDAC", clock: "PORT", free_days: 0, free_hours: 30, basis: "hours from flight arrival (admin-editable)",
    slabs: [ { from_day: 1, to_day: 3, usd_per_kg: 0.05 }, { from_day: 4, to_day: null, usd_per_kg: 0.1 } ],
    penal_multiplier: 1, penal_after_day: null, escalation_pct_annual: 0, waivers: [],
  },
  {
    port_code: "BDMGL", clock: "PORT", free_days: 4, basis: "calendar days from landing",
    slabs: [ { from_day: 1, to_day: 7, usd_20: 5, usd_40: 10 }, { from_day: 8, to_day: null, usd_20: 10, usd_40: 20 } ],
    penal_multiplier: 1, penal_after_day: null, escalation_pct_annual: 0, waivers: [],
  },
];

/* ------------------------------------------------------------------ */
/* parties                                                              */
/* ------------------------------------------------------------------ */
const customerSeeds = [
  { key: "shapla", name: "Shapla Consumer Goods Ltd", cls: "COMMERCIAL", branch: "CTG", limit: 8000000, terms: 30, stop: 60, tier: "A", aeo: false, contact: "Mr. Habibur Rahman", city: "Chattogram" },
  { key: "kashful", name: "Kashful Steel Industries Ltd", cls: "MANUFACTURER", branch: "CTG", limit: 12000000, terms: 45, stop: 90, tier: "A", aeo: true, contact: "Ms. Sharmin Akhter", city: "Sitakunda, Chattogram" },
  { key: "nilkantha", name: "Nilkantha Apparels Ltd", cls: "BONDED_EOU", branch: "CTG", limit: 10000000, terms: 30, stop: 60, tier: "A", aeo: true, bonded: true, contact: "Mr. Towhidul Islam", city: "CEPZ Road, Chattogram" },
  { key: "bokul", name: "Bokul Knitwear Ltd", cls: "BONDED_EOU", branch: "DHK", limit: 6000000, terms: 30, stop: 60, tier: "B", aeo: false, bonded: true, contact: "Ms. Nazma Parvin", city: "Gazipur" },
  { key: "shimul", name: "Shimul Pharmaceuticals Ltd", cls: "MANUFACTURER", branch: "DHK", limit: 9000000, terms: 30, stop: 60, tier: "A", aeo: false, contact: "Dr. Faisal Mahmud", city: "Tongi, Gazipur" },
  { key: "krishnachura", name: "Krishnachura Agro Foods Ltd", cls: "COMMERCIAL", branch: "CTG", limit: 4000000, terms: 15, stop: 45, tier: "B", aeo: false, contact: "Mr. Anwar Hossain", city: "Khatunganj, Chattogram" },
  { key: "hijol", name: "Hijol Traders", cls: "COMMERCIAL", branch: "BNP", limit: 2500000, terms: 15, stop: 45, tier: "C", aeo: false, contact: "Mr. Delwar Hossain", city: "Jashore", risk: "Two invoices settled >90 days late in FY2025-26. Keep on 15-day terms; no credit increase without Finance Controller review." },
  { key: "doyel", name: "Doyel Electronics Ltd", cls: "COMMERCIAL", branch: "DHK", limit: 5000000, terms: 30, stop: 60, tier: "B", aeo: false, contact: "Mr. Rakib Uddin", city: "Tejgaon, Dhaka" },
  { key: "kadam", name: "Kadam Textile Mills Ltd", cls: "BONDED_EOU", branch: "CTG", limit: 15000000, terms: 45, stop: 90, tier: "A", aeo: true, bonded: true, contact: "Mr. Saiful Karim", city: "Mirsharai, Chattogram" },
  { key: "palash", name: "Palash Motors & Parts Ltd", cls: "COMMERCIAL", branch: "DHK", limit: 3000000, terms: 30, stop: 60, tier: "C", aeo: false, contact: "Mr. Jubayer Ahmed", city: "Bangshal, Dhaka", missingIrc: true },
];

const parties = [];
const cust = {};
customerSeeds.forEach((c, i) => {
  const p = {
    id: uuid(), code: `CUS-${pad(i + 1, 3)}`, type: "CUSTOMER", name: c.name, branch_id: br[c.branch].id,
    contact_person: c.contact, phone: `+8801${int(3, 9)}${pad(int(0, 99999999), 8)}`, email: `imports@${c.key}.example.com`,
    address: c.city, bin_no: `00${pad(int(1000000, 9999999), 7)}-0${int(1, 9)}01`, tin_no: pad(int(100000000000, 999999999999), 12),
    irc_no: c.missingIrc ? null : `BA-${pad(int(100000, 999999), 6)}`, erc_no: c.bonded ? `RA-${pad(int(100000, 999999), 6)}` : null,
    trade_licence_no: `TRAD/${c.branch}/${pad(int(10000, 99999), 5)}/2026`, trade_licence_expiry: c.key === "palash" ? "2026-11-30" : "2027-06-30",
    importer_class: c.cls, aeo_status: c.aeo, bonded: !!c.bonded, credit_limit_bdt: c.limit, payment_terms_days: c.terms,
    aging_stop_days: c.stop, tier: c.tier, credit_risk_notes: c.risk ?? null, key: c.key, since: `20${int(16, 23)}-0${int(1, 9)}-01`,
  };
  parties.push(p);
  cust[c.key] = p;
});

const vendorSeeds = [
  ["SHIPPING_LINE", "Bay Ocean Lines", "BOL", "Agrabad, Chattogram"],
  ["SHIPPING_LINE", "Indus Container Line", "ICX", "Agrabad, Chattogram"],
  ["SHIPPING_LINE", "Orient Star Shipping", "OSS", "Sheikh Mujib Road, Chattogram"],
  ["AIRLINE", "SkyBridge Cargo Airlines", "SBC", "HSIA Cargo Village, Dhaka"],
  ["AIRLINE", "Gulf Falcon Air Cargo", "GFA", "HSIA Cargo Village, Dhaka"],
  ["TRUCK_VENDOR", "Rahman Transport Agency", "RTA", "Kadamtoli Truck Stand, Chattogram"],
  ["TRUCK_VENDOR", "Sonargaon Carriers", "SGC", "Tejgaon I/A, Dhaka"],
  ["TRUCK_VENDOR", "Benapole Highway Movers", "BHM", "Benapole, Jashore"],
  ["CFS", "Seaview Off-Dock CFS", "SVD", "Patenga, Chattogram"],
  ["CFS", "Karnafuli Container Depot", "KCD", "North Patenga, Chattogram"],
  ["OVERSEAS_AGENT", "Eastlink Logistics Co.", "EAL", "Shanghai, China"],
  ["OVERSEAS_AGENT", "Nordfracht Spedition GmbH", "NFS", "Hamburg, Germany"],
  ["OVERSEAS_AGENT", "Lionport Forwarding Pte", "LPF", "Singapore"],
  ["OVERSEAS_AGENT", "Gateway Cargo Services", "GCS", "Kolkata, India"],
  ["INSURER", "Mohona General Insurance Co.", "MGI", "Dilkusha, Dhaka"],
  ["LABOR", "Port Labour Handling Co-op", "PLH", "Chattogram Port"],
];
const vend = {};
vendorSeeds.forEach(([type, name, code, address]) => {
  const p = {
    id: uuid(), code, type, name, branch_id: br[type === "AIRLINE" || code === "SGC" ? "DHK" : code === "BHM" ? "BNP" : "CTG"].id,
    contact_person: null, phone: `+8801${int(3, 9)}${pad(int(0, 99999999), 8)}`, email: `ops@${code.toLowerCase()}.example.com`, address,
    bin_no: `00${pad(int(1000000, 9999999), 7)}-0${int(1, 9)}01`, tin_no: pad(int(100000000000, 999999999999), 12),
    irc_no: null, erc_no: null, trade_licence_no: null, trade_licence_expiry: null, importer_class: null, aeo_status: false, bonded: false,
    credit_limit_bdt: null, payment_terms_days: type === "TRUCK_VENDOR" ? 15 : 7, aging_stop_days: null, tier: null, credit_risk_notes: null, key: code.toLowerCase(), since: "2019-01-01",
  };
  parties.push(p);
  vend[code] = p;
});

/* ------------------------------------------------------------------ */
/* RBAC: roles, users, SoD                                              */
/* ------------------------------------------------------------------ */
const ALL_VIEW = ["crm.inquiry.view", "crm.customer.view", "crm.rate_card.view", "crm.cost_sheet.view", "crm.quotation.view", "jobs.job.view", "freight.view", "customs.view", "customs.duty_calc.use", "customs.demurrage.view", "transport.view", "wms.view", "finance.job_cost.view", "finance.invoice.view", "finance.ar.view", "finance.ap.view", "mis.dashboard.view"];
const roles = [
  { id: "super_admin", name: "System Super Admin", class: "INTERNAL", mfa_required: true, margin_view: "Masked*", modules: { M1: "Config", M2: "Config", M3: "Config", M4: "Config", M5: "Config", M6: "Config", M7: "Config", M8: "Full Admin" },
    capabilities: [...ALL_VIEW, "fleet.view", "hr.view", "compliance.view", "compliance.manage", "feedback.view", "rbac.role.view", "rbac.role.assign", "rbac.user.create", "rbac.break_glass", "audit.view", "config.tariff.manage", "mis.export"] },
  { id: "management", name: "Executive / Management", class: "INTERNAL", mfa_required: true, margin_view: "Full", modules: { M1: "R, App", M2: "R", M3: "R", M4: "R", M5: "R", M6: "R", M7: "R, App (High)", M8: "Full MIS" },
    capabilities: [...ALL_VIEW, "finance.job_cost.view_margin", "crm.cost_sheet.approve_discount", "finance.overrun.approve", "finance.vendor_bill.approve", "wms.writeoff.approve", "fleet.view", "hr.view", "compliance.view", "feedback.view", "mis.export", "audit.view", "rbac.role.view"] },
  { id: "branch_manager", name: "Branch Manager", class: "INTERNAL", mfa_required: true, margin_view: "Branch", modules: { M1: "R, App", M2: "R, Reassign", M3: "R", M4: "R", M5: "R", M6: "R", M7: "R, App (Limit)", M8: "Branch MIS" },
    capabilities: [...ALL_VIEW, "finance.job_cost.view_margin", "crm.cost_sheet.approve_discount", "jobs.job.reassign", "finance.overrun.approve", "fleet.view", "compliance.view", "feedback.view", "mis.export"] },
  { id: "sales_cs", name: "Sales & Customer Service", class: "INTERNAL", mfa_required: false, margin_view: "Quote Only", modules: { M1: "CRUD (Own)", M2: "R (Own)", M3: "R, Notify", M4: "R (Status)", M5: "R (POD)", M6: "R (Stock)", M7: "R (Ageing)", M8: "Feedback CRUD" },
    capabilities: ["crm.inquiry.view", "crm.inquiry.create", "crm.customer.view", "crm.customer.create", "crm.quotation.view", "crm.quotation.create", "crm.quotation.send", "crm.cost_sheet.view", "jobs.job.view", "freight.view", "customs.view", "transport.view", "wms.view", "finance.ar.view", "feedback.view", "feedback.manage", "mis.dashboard.view"] },
  { id: "pricing", name: "Pricing Specialist", class: "INTERNAL", mfa_required: false, margin_view: "Est. Only", modules: { M1: "R, Costing", M2: "—", M3: "R (Rates)", M4: "R (Tariff)", M5: "R (Rates)", M6: "—", M7: "—", M8: "Rate MIS" },
    capabilities: ["crm.inquiry.view", "crm.customer.view", "crm.rate_card.view", "crm.rate_card.edit", "crm.cost_sheet.view", "crm.cost_sheet.create", "crm.quotation.view", "crm.quotation.create", "freight.view", "customs.duty_calc.use", "transport.view", "mis.dashboard.view", "finance.job_cost.view_estimate"] },
  { id: "operations", name: "Operations Officer", class: "INTERNAL", mfa_required: false, margin_view: "Masked", modules: { M1: "R (Won)", M2: "CRUD (Job)", M3: "CRUD (Ops)", M4: "R", M5: "R, Empty Ret", M6: "R", M7: "Cost Rev, Claim", M8: "Ops MIS" },
    capabilities: ["crm.inquiry.view", "crm.quotation.view", "crm.customer.view", "jobs.job.view", "jobs.job.create", "jobs.document.upload", "freight.view", "freight.booking.manage", "freight.arrival.manage", "freight.prearrival.request", "customs.view", "customs.demurrage.view", "transport.view", "transport.empty_return.manage", "wms.view", "finance.job_cost.view", "finance.job.close_request", "finance.claim.manage", "mis.dashboard.view"] },
  { id: "doc_compliance", name: "Documentation & Compliance", class: "INTERNAL", mfa_required: false, margin_view: "None", modules: { M1: "R", M2: "CRUD, Verify, BSW", M3: "R", M4: "R (Docs)", M5: "—", M6: "R (Bond Docs)", M7: "—", M8: "Licence Vault" },
    capabilities: ["crm.inquiry.view", "crm.customer.view", "jobs.job.view", "jobs.document.upload", "jobs.document.verify", "jobs.discrepancy.waive", "jobs.permit.manage", "freight.view", "customs.view", "wms.view", "wms.bond.view", "wms.writeoff.approve", "compliance.view", "compliance.manage", "mis.dashboard.view"] },
  { id: "freight_coord", name: "Freight Coordinator", class: "INTERNAL", mfa_required: false, margin_view: "Buy/Sell", modules: { M1: "R", M2: "R", M3: "CRUD (Book/BL)", M4: "R (IGM)", M5: "—", M6: "—", M7: "R (Freight Bills)", M8: "Carrier MIS" },
    capabilities: ["crm.inquiry.view", "crm.rate_card.view", "jobs.job.view", "freight.view", "freight.booking.manage", "freight.arrival.manage", "freight.prearrival.request", "customs.view", "finance.ap.view", "finance.job_cost.view", "finance.job_cost.view_margin", "mis.dashboard.view"] },
  { id: "cnf_agent", name: "Licensed C&F Agent", class: "INTERNAL", mfa_required: true, margin_view: "None", modules: { M1: "—", M2: "R (Docs)", M3: "R (IGM)", M4: "CRUD (GD/DO)", M5: "—", M6: "R (Ex-Bond)", M7: "Advance Req", M8: "Customs KPI" },
    capabilities: ["jobs.job.view", "freight.view", "customs.view", "customs.duty_calc.use", "customs.gd.file", "customs.duty_payment.request", "customs.demurrage.view", "customs.gate_pass.manage", "wms.view", "mis.dashboard.view"] },
  { id: "port_liaison", name: "Port Liaison Officer", class: "INTERNAL", mfa_required: false, margin_view: "None", modules: { M1: "—", M2: "R (Summary)", M3: "—", M4: "Gate Pass, Bills", M5: "Dispatch Hand", M6: "—", M7: "Port Voucher Up", M8: "Port Alerts" },
    capabilities: ["jobs.job.view", "customs.view", "customs.demurrage.view", "customs.gate_pass.manage", "transport.view", "field.port_gate", "mis.dashboard.view"] },
  { id: "transport_mgr", name: "Transport Manager / Dispatcher", class: "INTERNAL", mfa_required: false, margin_view: "Trip Cost", modules: { M1: "—", M2: "R (Cargo)", M3: "R (Pickup)", M4: "R (Gate Pass)", M5: "CRUD (Trip/Exp)", M6: "R (Dispatch)", M7: "Vendor Bill Ver", M8: "Fleet CRUD" },
    capabilities: ["jobs.job.view", "freight.view", "customs.view", "transport.view", "transport.trip.manage", "transport.expense.submit", "transport.pod.view", "transport.empty_return.manage", "wms.view", "finance.ap.view", "finance.vendor_bill.prepare", "fleet.view", "fleet.manage", "mis.dashboard.view"] },
  { id: "driver", name: "Driver (Mobile PWA)", class: "INTERNAL", mfa_required: false, margin_view: "None", modules: { M1: "—", M2: "—", M3: "—", M4: "—", M5: "Assigned Trip + POD", M6: "—", M7: "Exp Photo Up", M8: "Own Log" },
    capabilities: ["field.pod", "field.trip_expense", "transport.pod.capture", "transport.expense.submit"] },
  { id: "warehouse_mgr", name: "Warehouse Manager / Ops", class: "INTERNAL", mfa_required: false, margin_view: "None", modules: { M1: "—", M2: "R (Cargo)", M3: "—", M4: "R (Bond B/E)", M5: "Handover", M6: "CRUD (GRN/CBMS)", M7: "—", M8: "Stock MIS" },
    capabilities: ["jobs.job.view", "customs.view", "transport.view", "wms.view", "wms.grn.manage", "wms.cycle_count.manage", "wms.bond.view", "wms.writeoff.approve", "mis.dashboard.view"] },
  { id: "accounts", name: "Accounts & Billing", class: "INTERNAL", mfa_required: true, margin_view: "Full", modules: { M1: "KYC Check", M2: "R (Tax Docs)", M3: "—", M4: "Duty Pay Entry", M5: "Settle Adv", M6: "—", M7: "CRUD (Inv/AR/AP)", M8: "Fin/VAT Rep" },
    capabilities: ["crm.customer.view", "jobs.job.view", "customs.view", "transport.view", "transport.expense.settle", "finance.job_cost.view", "finance.job_cost.view_margin", "finance.invoice.view", "finance.invoice.create", "finance.ar.view", "finance.receipt.create", "finance.ap.view", "finance.vendor_bill.prepare", "finance.claim.manage", "compliance.view", "mis.dashboard.view", "mis.export"] },
  { id: "finance_controller", name: "Finance Controller", class: "INTERNAL", mfa_required: true, margin_view: "Full", modules: { M1: "Credit App", M2: "—", M3: "—", M4: "Duty Pay App", M5: "Exp App", M6: "—", M7: "Finalize, Pay App, Close", M8: "Full Fin MIS" },
    capabilities: ["crm.customer.view", "crm.credit.approve_override", "jobs.job.view", "customs.view", "customs.duty_payment.approve", "transport.view", "transport.expense.approve", "finance.job_cost.view", "finance.job_cost.view_margin", "finance.overrun.approve", "finance.invoice.view", "finance.invoice.finalize", "finance.credit_note.approve", "finance.ar.view", "finance.ap.view", "finance.vendor_bill.approve", "finance.job.close", "finance.claim.manage", "compliance.view", "mis.dashboard.view", "mis.export"] },
  { id: "hr_payroll", name: "HR & Payroll Officer", class: "INTERNAL", mfa_required: true, margin_view: "None", modules: { M1: "—", M2: "—", M3: "—", M4: "—", M5: "R (Trip Allow)", M6: "—", M7: "—", M8: "HR/Payroll CRUD" },
    capabilities: ["transport.view", "hr.view", "hr.manage", "hr.salary.view", "mis.dashboard.view"] },
  { id: "auditor", name: "Internal / External Auditor", class: "INTERNAL", mfa_required: true, margin_view: "Full (RO)", modules: { M1: "R (Audit)", M2: "R (Audit)", M3: "R (Audit)", M4: "R (Audit)", M5: "R (Audit)", M6: "R (Bond Audit)", M7: "R (Mushak/GL)", M8: "Audit Export" },
    capabilities: [...ALL_VIEW, "finance.job_cost.view_margin", "wms.bond.view", "fleet.view", "compliance.view", "feedback.view", "audit.view", "rbac.role.view", "mis.export"] },
  { id: "portal_customer", name: "Customer Portal", class: "PORTAL", mfa_required: false, margin_view: "None", modules: { M1: "Inquiry, View Q", M2: "Upload Docs", M3: "Track", M4: "Status Only", M5: "View POD", M6: "Own Stock R", M7: "View Inv/MR", M8: "Submit CSAT" },
    capabilities: ["portal.home", "portal.inquiry.create", "portal.track", "portal.docs.upload", "portal.pod.view", "portal.invoice.view", "portal.feedback.submit"] },
  { id: "portal_agent", name: "Overseas Agent Portal", class: "PORTAL", mfa_required: false, margin_view: "None", modules: { M1: "—", M2: "Upload Origin Docs", M3: "Pre-Alert / IGM", M4: "—", M5: "—", M6: "—", M7: "—", M8: "—" },
    capabilities: ["portal.home", "portal.track", "portal.origin_docs.upload", "portal.prealert"] },
  { id: "portal_vendor", name: "Hired Transport Vendor", class: "PORTAL", mfa_required: false, margin_view: "None", modules: { M1: "—", M2: "—", M3: "—", M4: "—", M5: "Accept Trip, Vehicle", M6: "—", M7: "Submit Trip Bill", M8: "—" },
    capabilities: ["portal.home", "portal.trip.accept", "portal.trip_bill.submit"] },
];

const sodRules = [
  { id: "SOD-01", maker: "Create Cost Sheet / Quotation", checker: "Approve Below-Floor Margin Discount", guard: "Escalates to Branch Manager / Management.", entity: "cost_sheet" },
  { id: "SOD-02", maker: "Submit Customer Inquiry / Quote", checker: "Approve Customer Credit Limit Override", guard: "Credit approval restricted to Finance Controller.", entity: "credit_override" },
  { id: "SOD-03", maker: "Request Duty/Port Advance (C&F)", checker: "Authorize Disbursement / Pay Order (Finance)", guard: "Requires dual sign-off; DB CHECK (requested_by_id <> approved_by_id).", entity: "duty_payment" },
  { id: "SOD-04", maker: "Prepare Vendor Bill / Trip Expense", checker: "Approve Vendor Payment Voucher", guard: "Maker (Accounts/Transport) separated from Checker (Finance Controller).", entity: "vendor_bill" },
  { id: "SOD-05", maker: "Create/Edit Mushak 6.3 Draft Invoice", checker: "Issue Credit/Debit Note Adjustment", guard: "Reversal/adjustment note requires Finance Controller MFA approval.", entity: "credit_note" },
  { id: "SOD-06", maker: "Perform Operational Job Costing", checker: "Execute Final Financial Job Closing", guard: "Operations submits close readiness; Finance Controller applies immutable lock.", entity: "job_close" },
  { id: "SOD-07", maker: "Record Inbound Warehouse Stock / Cycle Count", checker: "Approve Bonded Write-Off", guard: "Write-off/shrinkage requires Warehouse Manager + Compliance + Management approval.", entity: "writeoff" },
  { id: "SOD-08", maker: "Create New User Account", checker: "Assign Super Admin / Finance Controller Role", guard: "Privileged role assignment requires dual-admin confirmation and alerts Security/Audit.", entity: "role_assignment" },
];

const userSeeds = [
  ["Arif Hossain", "super_admin", ["DHK", "CTG", "BNP"], "Head of IT & Systems"],
  ["Nusrat Jahan", "management", ["DHK", "CTG", "BNP"], "Managing Director"],
  ["Kamal Uddin", "branch_manager", ["CTG"], "Branch Manager, Chattogram"],
  ["Tania Akter", "sales_cs", ["CTG", "DHK"], "Key Account Manager"],
  ["Rafiq Islam", "pricing", ["CTG", "DHK", "BNP"], "Pricing Specialist"],
  ["Sabbir Ahmed", "operations", ["CTG"], "Operations Officer"],
  ["Farhana Rahman", "doc_compliance", ["CTG", "DHK"], "Documentation Lead"],
  ["Imran Chowdhury", "freight_coord", ["CTG", "DHK"], "Freight Coordinator"],
  ["Mizanur Rahman", "cnf_agent", ["CTG"], "Licensed C&F Agent (Chattogram)"],
  ["Jahid Hasan", "port_liaison", ["CTG"], "Port Liaison Officer"],
  ["Shahidul Alam", "transport_mgr", ["CTG", "DHK"], "Transport Manager"],
  ["Abdul Karim", "driver", ["CTG"], "Driver — Prime Mover"],
  ["Rumana Begum", "warehouse_mgr", ["CTG"], "Warehouse Manager"],
  ["Mahmudul Hasan", "accounts", ["CTG", "DHK", "BNP"], "Senior Accounts Officer"],
  ["Shirin Sultana", "finance_controller", ["DHK", "CTG", "BNP"], "Finance Controller"],
  ["Laila Arjumand", "hr_payroll", ["DHK", "CTG", "BNP"], "HR & Payroll Officer"],
  ["Zahid Khan", "auditor", ["DHK", "CTG", "BNP"], "Internal Auditor"],
  ["Habibur Rahman", "portal_customer", [], "Import Manager, Shapla Consumer Goods"],
  ["Li Wei", "portal_agent", [], "Ops Supervisor, Eastlink Logistics"],
  ["Motaleb Mia", "portal_vendor", [], "Proprietor, Rahman Transport Agency"],
];
const limits = { management: 50000000, branch_manager: 2000000, finance_controller: 25000000, accounts: 500000 };
const users = userSeeds.map(([name, role, brs, title], i) => {
  const r = roles.find((x) => x.id === role);
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".").replace(/\.$/, "")}@demo-logistics.example.com`;
  return {
    id: uuid(), name, email, title, role_id: role, account_class: r.class,
    branch_ids: brs.map((c) => br[c].id), port_codes: brs.includes("CTG") ? ["BDCGP", "BDKICD"] : brs.includes("BNP") ? ["BDBEN"] : brs.includes("DHK") ? ["BDDAC", "BDKICD"] : [],
    service_lines: ["FREIGHT", "CNF", "TRANSPORT", "WAREHOUSING", "BONDED_WAREHOUSING"],
    warehouse_ids: [], party_id: role === "portal_customer" ? cust.shapla.id : role === "portal_agent" ? vend.EAL.id : role === "portal_vendor" ? vend.RTA.id : null,
    max_approval_amount_bdt: limits[role] ?? 0, mfa_enabled: r.mfa_required, status: "ACTIVE",
    valid_from: "2025-01-01T00:00:00.000Z", valid_until: null, last_login_at: at(-int(0, 3), -int(1, 8)), demo_order: i,
  };
});
const U = Object.fromEntries(users.map((u) => [u.role_id, u]));

/* ------------------------------------------------------------------ */
/* job seeds                                                            */
/* ------------------------------------------------------------------ */
const IMPORT_FLOW = ["OPENED", "DOCS_PENDING", "DOCS_VERIFIED", "IN_TRANSIT", "ARRIVED", "GD_FILED", "ASSESSED", "DUTY_PAID", "RELEASED", "IN_DELIVERY", "DELIVERED", "BILLED", "CLOSED"];
const EXPORT_FLOW = ["OPENED", "DOCS_PENDING", "DOCS_VERIFIED", "BOOKED", "STUFFED", "GD_FILED", "ASSESSED", "SHIPPED", "BILLED", "CLOSED"];
const STEP = { OPENED: 4, DOCS_PENDING: 5, DOCS_VERIFIED: 6, BOOKED: 7, STUFFED: 8, IN_TRANSIT: 9, ARRIVED: 10, GD_FILED: 12, ASSESSED: 13, DUTY_PAID: 14, RELEASED: 16, SHIPPED: 16, IN_DELIVERY: 20, DELIVERED: 22, BILLED: 28, CLOSED: 30 };
const reached = (job, stage) => {
  const flow = job.direction === "IMPORT" ? IMPORT_FLOW : EXPORT_FLOW;
  return flow.indexOf(job.stage) >= flow.indexOf(stage) && flow.indexOf(stage) >= 0;
};

// [dir, mode, branch, customer, hs, origin, dest, stage, containers, fob USD, extras]
const jobSeeds = [
  ["IMPORT", "SEA_FCL", "CTG", "shapla", "85166000", "CNSHA", "BDCGP", "ASSESSED", "1x20GP", 10000, { freight: 600, ins: 100, golden: "TC1", commodity: "Electric ovens and cookers (household)", incoterm: "FOB", carrier: "BOL", landing: -4.2, lane: "YELLOW" }],
  ["IMPORT", "SEA_FCL", "CTG", "kashful", "72085100", "CNTSN", "BDCGP", "BILLED", "1x20GP", 10000, { freight: 600, ins: 100, golden: "TC2", commodity: "Hot-rolled steel plates, 12 mm", incoterm: "CFR", carrier: "ICX", landing: -32, goldenInvoice: true, lane: "GREEN" }],
  ["EXPORT", "SEA_FCL", "CTG", "nilkantha", "61091000", "BDCGP", "DEHAM", "SHIPPED", "2x40HC", 186000, { commodity: "Men's cotton knit T-shirts (RMG)", incoterm: "FOB", carrier: "OSS", bonded: true, warehousing: true, etd: -6 }],
  ["EXPORT", "SEA_FCL", "DHK", "bokul", "61102000", "BDKICD", "USNYC", "STUFFED", "1x40HC", 94000, { commodity: "Cotton knit pullovers", incoterm: "FCA", carrier: "BOL", bonded: true, etd: 3, cutoffHours: 20 }],
  ["IMPORT", "AIR", "DHK", "shimul", "30049099", "INBOM", "BDDAC", "RELEASED", null, 42000, { freight: 2100, ins: 0, commodity: "Oncology tablets, temperature-controlled", incoterm: "CPT", carrier: "SBC", landing: -2, chargeable: 860, gross: 720, cbm: 5.16, lane: "GREEN" }],
  ["IMPORT", "SEA_FCL", "CTG", "krishnachura", "08081000", "AUMEL", "BDCGP", "ARRIVED", "2x40RF", 52000, { freight: 7400, ins: 0, commodity: "Fresh apples (Royal Gala), reefer", incoterm: "CFR", carrier: "ICX", landing: -3.6, permitQuery: true, igmShort: 6 }],
  ["IMPORT", "LAND", "BNP", "hijol", "07031019", "INCCU", "BDBEN", "IN_DELIVERY", "3xTRUCK", 18500, { freight: 0, ins: 0, commodity: "Fresh onions, bulk bags", incoterm: "DAP", carrier: null, landing: -2.5, lane: "GREEN" }],
  ["IMPORT", "SEA_LCL", "DHK", "doyel", "85176200", "SGSIN", "BDCGP", "GD_FILED", "LCL", 27500, { freight: 420, ins: 60, commodity: "Network switches and routers", incoterm: "FOB", carrier: "OSS", landing: -3, cbm: 6.4, gross: 1850 }],
  ["IMPORT", "SEA_FCL", "CTG", "kadam", "55095300", "CNNGB", "BDCGP", "IN_DELIVERY", "2x40HC", 61000, { freight: 2800, ins: 250, commodity: "Polyester-cotton yarn (bonded raw material)", incoterm: "FOB", carrier: "BOL", bonded: true, warehousing: true, landing: -9, lane: "BLUE" }],
  ["IMPORT", "SEA_FCL", "CTG", "palash", "87089900", "CNTAO", "BDCGP", "DOCS_VERIFIED", "1x40GP", 23800, { freight: 1500, ins: 80, commodity: "Brake assemblies and clutch plates", incoterm: "FOB", carrier: "ICX", eta: 5, discrepancy: true }],
  ["EXPORT", "AIR", "DHK", "nilkantha", "62034200", "BDDAC", "GBLHR", "BILLED", null, 38000, { commodity: "Men's woven chino trousers (sample & urgent lot)", incoterm: "FCA", carrier: "GFA", etd: -24, chargeable: 1240, gross: 1100, cbm: 7.44 }],
  ["IMPORT", "SEA_FCL", "CTG", "shapla", "21069099", "MYPKG", "BDCGP", "DELIVERED", "2x20GP", 33000, { freight: 900, ins: 120, commodity: "Instant noodle seasoning premix", incoterm: "FOB", carrier: "OSS", landing: -13, lane: "GREEN", emptyPending: true }],
  ["IMPORT", "SEA_FCL", "CTG", "kashful", "39011000", "SAJED", "BDCGP", "IN_TRANSIT", "3x40GP", 118000, { freight: 4200, ins: 400, commodity: "LDPE resin, film grade", incoterm: "FOB", carrier: "BOL", eta: 6 }],
  ["IMPORT", "MULTIMODAL", "DHK", "doyel", "85414300", "CNSHA", "BDKICD", "DUTY_PAID", "1x40HC", 46000, { freight: 2300, ins: 150, commodity: "Mono-crystalline solar PV modules", incoterm: "FOB", carrier: "OSS", landing: -5, sroExempt: true, lane: "GREEN" }],
  ["EXPORT", "SEA_FCL", "CTG", "kadam", "61046200", "BDCGP", "ESBCN", "BOOKED", "2x40HC", 152000, { commodity: "Women's knit joggers", incoterm: "FOB", carrier: "ICX", bonded: true, etd: 2.5, cutoffHours: 30 }],
  ["IMPORT", "AIR", "DHK", "palash", "84713010", "CNCAN", "BDDAC", "OPENED", null, 31000, { freight: 1800, ins: 0, commodity: "Business laptops (for dealer network)", incoterm: "CPT", carrier: "SBC", eta: 9, chargeable: 420, gross: 380, cbm: 2.52 }],
  ["IMPORT", "SEA_FCL", "CTG", "hijol", "17019900", "BRSSZ", "BDCGP", "CLOSED", "3x20GP", 39500, { freight: 5100, ins: 140, commodity: "Refined white sugar, 50 kg bags", incoterm: "CFR", carrier: "ICX", landing: -64, lane: "YELLOW" }],
  ["EXPORT", "LAND", "BNP", "bokul", "63079000", "BDBEN", "INCCU", "CLOSED", "2xTRUCK", 21000, { commodity: "Cotton tote bags", incoterm: "DAP", carrier: null, etd: -48 }],
  ["IMPORT", "SEA_FCL", "CTG", "krishnachura", "04021000", "NZAKL", "BDCGP", "RELEASED", "2x20GP", 58000, { freight: 2600, ins: 200, commodity: "Skimmed milk powder, 25 kg bags", incoterm: "FOB", carrier: "BOL", landing: -6, lane: "YELLOW" }],
  ["IMPORT", "SEA_FCL", "CTG", "shimul", "29420000", "INNSA", "BDCGP", "DOCS_PENDING", "1x20GP", 76000, { freight: 650, ins: 90, commodity: "Pharmaceutical API (metformin HCl)", incoterm: "FOB", carrier: "OSS", eta: 12 }],
  ["EXPORT", "SEA_FCL", "CTG", "nilkantha", "61091000", "BDCGP", "NLRTM", "GD_FILED", "1x40HC", 88000, { commodity: "Ladies' knit tops", incoterm: "FOB", carrier: "BOL", bonded: true, etd: 4, lane: "GREEN" }],
  ["IMPORT", "SEA_FCL", "CTG", "kadam", "84483900", "DEHAM", "BDCGP", "DELIVERED", "1x20GP", 64000, { freight: 2900, ins: 210, commodity: "Spinning frame spare parts", incoterm: "FOB", carrier: "OSS", landing: -16, podDamage: true, lane: "RED" }],
  ["IMPORT", "AIR", "DHK", "doyel", "85177900", "HKHKG", "BDDAC", "CLOSED", null, 19800, { freight: 1450, ins: 0, commodity: "Mobile handset PCB assemblies", incoterm: "CPT", carrier: "GFA", landing: -55, chargeable: 310, gross: 260, cbm: 1.86, lane: "GREEN" }],
  ["IMPORT", "SEA_FCL", "CTG", "palash", "40111000", "CNTAO", "BDCGP", "ARRIVED", "1x40HC", 28400, { freight: 1700, ins: 90, commodity: "Passenger car radial tyres", incoterm: "FOB", carrier: "BOL", landing: -5.1 }],
];

// "Age" in days for job opening per stage
const OPEN_AGE = { OPENED: 1, DOCS_PENDING: 4, DOCS_VERIFIED: 9, BOOKED: 5, STUFFED: 7, IN_TRANSIT: 14, ARRIVED: 20, GD_FILED: 20, ASSESSED: 22, DUTY_PAID: 22, RELEASED: 24, SHIPPED: 22, IN_DELIVERY: 26, DELIVERED: 30, BILLED: 52, CLOSED: 85 };

const CONTAINER_OWNER = { BOL: "BOL", ICX: "ICX", OSS: "OSS" };
const vessels = { BOL: ["BAY HARMONY", "BAY PIONEER"], ICX: ["INDUS VOYAGER", "INDUS PEARL"], OSS: ["ORIENT GRACE", "ORIENT DAWN"] };

const jobs = [], containers = [], inquiries = [], costSheets = [], quotations = [], documents = [], verifications = [], permits = [];
const bookings = [], events = [], arrivals = [], declarations = [], dutyPayments = [], gatePasses = [], trips = [], expenses = [], pods = [], emptyReturns = [];
const jobCosts = [], invoices = [], receipts = [], vendorBills = [], claims = [], feedback = [], creditNotes = [];

let jobSeq = 400, inqSeq = 300, qtSeq = 210, dpSeq = 400, gpSeq = 0, trpSeq = 100, invSeq = 80, mrSeq = 50, vbSeq = 60, clmSeq = 10;
const mushakSeq = { DHK: 140, CTG: 212, BNP: 37 };
const staff = { ops: U.operations.id, docs: U.doc_compliance.id, cnf: U.cnf_agent.id, transport: U.transport_mgr.id, accounts: U.accounts.id, sales: U.sales_cs.id };

const DOCS_IMPORT = ["LC_COPY", "PROFORMA_INVOICE", "COMMERCIAL_INVOICE", "PACKING_LIST", "TRANSPORT_DOC", "CERT_OF_ORIGIN", "INSURANCE_COVER", "IRC", "TIN", "BIN"];
const DOCS_EXPORT = ["EXPORT_LC", "COMMERCIAL_INVOICE", "PACKING_LIST", "EXP_FORM", "BOND_UD_UP", "CERT_OF_ORIGIN", "INSPECTION_CERT"];
const ASY_CODE = { LC_COPY: "LC01", PROFORMA_INVOICE: "PI01", COMMERCIAL_INVOICE: "IN01", PACKING_LIST: "PL01", TRANSPORT_DOC: "BL01", CERT_OF_ORIGIN: "CO01", INSURANCE_COVER: "IC01", IRC: "IR01", TIN: "TN01", BIN: "BN01", EXPORT_LC: "LC02", EXP_FORM: "EX01", BOND_UD_UP: "UD01", INSPECTION_CERT: "IS01" };

function parseContainers(spec) {
  if (!spec || spec === "LCL") return [];
  const [n, type] = spec.split("x");
  return Array.from({ length: Number(n) }, () => type);
}

jobSeeds.forEach(([direction, mode, branchCode, custKey, hs, origin, dest, stage, cspec, fob, x], idx) => {
  const customer = cust[custKey];
  const branch = br[branchCode];
  const tariff = tariffBy[hs];
  const openAge = OPEN_AGE[stage] + (x.landing && x.landing < -20 ? Math.abs(x.landing) - 20 : 0) + int(0, 2);
  const openedAt = at(-openAge, int(0, 6));
  const types = parseContainers(cspec);
  const isTruck = types[0] === "TRUCK";
  const cTypes = isTruck ? [] : types;
  const gross = x.gross ?? (cTypes.length ? cTypes.reduce((s, t) => s + (t.startsWith("20") ? int(14000, 21000) : int(18000, 26000)), 0) : isTruck ? types.length * int(12000, 15000) : int(400, 2000));
  const cbm = x.cbm ?? (cTypes.length ? cTypes.reduce((s, t) => s + (t.startsWith("20") ? 28 : 58), 0) : isTruck ? types.length * 32 : r2(gross / 180));
  const volumetric = mode === "AIR" ? r2(cbm * 166.67) : mode === "SEA_LCL" ? cbm * 1000 : null;
  const chargeable = x.chargeable ?? (volumetric ? Math.max(gross, volumetric) : null);
  const serviceLines = ["FREIGHT", "CNF", "TRANSPORT"];
  if (x.warehousing) serviceLines.push(x.bonded ? "BONDED_WAREHOUSING" : "WAREHOUSING");
  if (x.incoterm === "CFR" || x.incoterm === "DAP" || x.incoterm === "CPT") serviceLines.splice(serviceLines.indexOf("FREIGHT"), 1);
  jobSeq++;
  const year = 2026;
  const jobNo = `JOB-${branchCode}-${direction === "IMPORT" ? "IMP" : "EXP"}-${year}-${pad(jobSeq, 5)}`;
  const jobId = uuid();
  const freightUsd = x.freight ?? 0;
  const insUsd = x.ins ?? 0;
  const importerClass = x.sroExempt ? "SRO_EXEMPT" : customer.importer_class;

  /* --- CRM chain (inquiry → cost sheet → quotation) --- */
  inqSeq++;
  const inquiryId = uuid();
  const inqAt = at(-openAge - int(5, 12), int(0, 5));
  inquiries.push({
    id: inquiryId, inq_no: `INQ-${year}-${pad(inqSeq)}`, customer_id: customer.id, lead_name: null, branch_id: branch.id, direction, mode,
    incoterm: x.incoterm, origin, destination: dest, commodity: x.commodity, hs_code: hs, packages: cTypes.length ? cTypes.length * int(300, 1200) : int(20, 220),
    gross_weight_kg: gross, net_weight_kg: Math.round(gross * 0.93), volume_cbm: cbm, volumetric_weight_kg: volumetric, chargeable_weight_kg: chargeable,
    containers: cTypes.length ? Object.entries(cTypes.reduce((m, t) => ((m[t] = (m[t] || 0) + 1), m), {})).map(([type, count]) => ({ type, count })) : [],
    warehousing: !!x.warehousing, bonded: !!x.bonded, cargo_value_usd: fob, status: "WON", created_by: U.sales_cs.id, created_at: inqAt, notes: null,
  });

  const nCont = Math.max(cTypes.length, isTruck ? types.length : 1);
  const est = duty({ fob, freight: freightUsd, insurance: insUsd || r2(fob * 0.01), fx: FX, rates: { ...tariff, at: atFor(importerClass) } });
  const lines = [];
  const L = (category, description, vendor, buy, sell, reimb, service_code = null) => lines.push({ id: uuid(), category, description, vendor_id: vendor?.id ?? null, buy_currency: "BDT", buy_amount: r2(buy), fx_rate: 1, buy_bdt: r2(buy), sell_bdt: r2(sell), is_reimbursable: reimb, service_code });
  const carrier = x.carrier ? vend[x.carrier] : null;
  if (serviceLines.includes("FREIGHT")) {
    const fb = (mode === "AIR" ? (chargeable ?? 500) * 2.1 : nCont * (cTypes[0]?.startsWith("40") ? 1650 : 950)) * FX;
    lines.push({ id: uuid(), category: "FREIGHT", description: mode === "AIR" ? `Air freight ${origin}→${dest} (${chargeable} kg chargeable)` : `Ocean freight ${origin}→${dest}`, vendor_id: carrier?.id ?? null, buy_currency: "USD", buy_amount: r2(fb / FX), fx_rate: FX, buy_bdt: r2(fb), sell_bdt: r2(fb * 1.11), is_reimbursable: false, service_code: "S015.10" });
  }
  if (direction === "IMPORT") {
    L("CUSTOMS_DUTY", `Customs duty & taxes (est., HS ${hs})`, null, est.total, est.total, true);
    L("PORT_TERMINAL", `Port / terminal charges (${ports.find((p) => p.code === dest).short})`, null, nCont * 16500, nCont * 16500, true);
    if (mode !== "AIR" && mode !== "LAND") L("PORT_TERMINAL", "Shipping line DO & local charges", carrier, nCont * 13800, nCont * 13800, true);
  } else {
    L("PORT_TERMINAL", "Port gate-in, THC & EGM charges", null, nCont * 9800, nCont * 9800, true);
  }
  L("CNF_SERVICE", "C&F agency service", null, 0, direction === "IMPORT" ? 18000 + nCont * 4000 : 12000 + nCont * 3000, false, "S015.20");
  const truckCount = isTruck ? types.length : nCont;
  const tr = (branchCode === "BNP" ? 14500 : mode === "AIR" ? 9500 : 28500) * truckCount;
  L("TRANSPORT", direction === "IMPORT" ? "Inland transport to consignee" : "Factory pickup & haulage to port", vend[branchCode === "BNP" ? "BHM" : branchCode === "DHK" ? "SGC" : "RTA"], tr, r2(tr * 1.16), false, "S048.00");
  if (x.warehousing) L("WAREHOUSING", x.bonded ? "Bonded storage & handling (est. 14 days)" : "Storage & handling", null, nCont * 7000, nCont * 9800, false, "WH-STOR");
  L("MISC", "Documentation, BSW & courier", null, 1800, 3500, false, "S015.20");
  const taxable = lines.filter((l) => !l.is_reimbursable);
  const totalBuy = r2(lines.reduce((s, l) => s + l.buy_bdt, 0));
  const totalSell = r2(lines.reduce((s, l) => s + l.sell_bdt, 0));
  const marginBdt = r2(taxable.reduce((s, l) => s + l.sell_bdt - l.buy_bdt, 0));
  const serviceSell = r2(taxable.reduce((s, l) => s + l.sell_bdt, 0));
  const csId = uuid();
  costSheets.push({ id: csId, cs_no: `CS-${year}-${pad(inqSeq)}`, inquiry_id: inquiryId, version: 1, lines, total_buy_bdt: totalBuy, total_sell_bdt: totalSell, margin_bdt: marginBdt, margin_pct: r2((marginBdt / serviceSell) * 100), min_margin_pct: 12, status: "FROZEN", created_by: U.pricing.id, created_at: at(-openAge - 4), approved_by: null, approved_at: null, fx_rate_usd: FX });
  qtSeq++;
  const reimb = r2(lines.filter((l) => l.is_reimbursable).reduce((s, l) => s + l.sell_bdt, 0));
  quotations.push({ id: uuid(), qt_no: `QT-${year}-${pad(qtSeq)}-v1`, inquiry_id: inquiryId, cost_sheet_id: csId, customer_id: customer.id, version: 1, valid_until: dateOnly(-openAge + 10), payment_terms: `${customer.payment_terms_days} days from invoice`, vat_mode: "EXCLUSIVE", free_time_days: direction === "IMPORT" && mode !== "AIR" ? 14 : null, reimbursable_estimate_bdt: reimb, service_fee_bdt: serviceSell, vat_bdt: r2(serviceSell * 0.15), total_bdt: r2(reimb + serviceSell * 1.15), status: "WON", sent_at: at(-openAge - 3), decided_at: at(-openAge - 1), work_order_no: `WO-${customer.code}-${pad(int(100, 999), 3)}`, created_by: U.sales_cs.id });
  inquiries.at(-1).quotation_id = quotations.at(-1).id;

  /* --- timing --- */
  const landingAt = x.landing != null ? at(x.landing, 0) : null;
  const etaAt = x.eta != null ? at(x.eta) : landingAt;
  const etdAt = x.etd != null ? at(x.etd) : direction === "IMPORT" ? at((x.landing ?? x.eta ?? 5) - (mode === "AIR" ? 2 : 18)) : null;

  const job = {
    id: jobId, job_no: jobNo, direction, mode, branch_id: branch.id, customer_id: customer.id, inquiry_id: inquiryId, quotation_id: quotations.at(-1).id,
    cost_sheet_id: csId, work_order_no: quotations.at(-1).work_order_no, incoterm: x.incoterm, origin, destination: dest, port_code: direction === "IMPORT" ? dest : origin,
    commodity: x.commodity, hs_code: hs, packages: inquiries.at(-1).packages, gross_weight_kg: gross, volume_cbm: cbm, chargeable_weight_kg: chargeable,
    cargo_value_usd: fob, freight_usd: freightUsd, insurance_usd: insUsd, importer_class: importerClass, service_lines: serviceLines, bonded: !!x.bonded, enable_warehousing: !!x.warehousing,
    stage, step: STEP[stage], status: stage === "CLOSED" ? "CLOSED" : "ACTIVE", discrepancy_open: !!x.discrepancy, carrier_id: carrier?.id ?? null,
    transport_doc_no: null, transport_doc_type: mode === "AIR" ? "AWB" : mode === "LAND" ? "TRUCK_CHALLAN" : "BL", etd: etdAt, eta: etaAt, landed_at: landingAt && reached({ direction, stage }, "ARRIVED") ? landingAt : null,
    assigned: staff, opened_at: openedAt, opened_by: U.operations.id, closed_at: null, golden_case: x.golden ?? null, legal_hold: false, tags: [],
  };
  if (mode === "AIR") job.transport_doc_no = `${x.carrier === "SBC" ? "781" : "176"}-${pad(int(10000000, 99999999), 8)}`;
  else if (mode !== "LAND") job.transport_doc_no = `${x.carrier}${direction === "IMPORT" ? origin.slice(2) : "CGP"}${pad(int(1000000, 9999999), 7)}`;
  else job.transport_doc_no = `BEN-${pad(int(10000, 99999), 5)}`;
  jobs.push(job);

  /* --- containers --- */
  const jobContainers = cTypes.map((t) => {
    const no = iso6346(CONTAINER_OWNER[x.carrier] ?? "BOL", pad(int(100000, 999999), 6));
    const c = {
      container_no: no, job_id: jobId, type: t, seal_no: `BD${pad(int(1000000, 9999999), 7)}`, gross_kg: Math.round(gross / cTypes.length), carrier_id: carrier?.id ?? null,
      port_code: job.port_code, landed_at: null, gate_out_at: null, empty_returned_at: null, depot: null, status: "BOOKED", negotiated_free_days: direction === "IMPORT" ? 14 : null,
      line_free_days: t.includes("RF") ? 2 : 4, deposit_bdt: direction === "IMPORT" ? (t.startsWith("40") ? 40000 : 25000) : 0,
    };
    // the quote negotiated 14 free days on most, but not all B/Ls carry it
    if (idx % 3 === 0) c.negotiated_free_days = null;
    containers.push(c);
    return c;
  });

  /* --- documents & verification --- */
  const docTypes = direction === "IMPORT" ? DOCS_IMPORT : DOCS_EXPORT.filter((d) => d !== "BOND_UD_UP" || x.bonded);
  const docsReceived = reached(job, "DOCS_VERIFIED") ? docTypes.length : stage === "DOCS_PENDING" ? docTypes.length - 3 : 2;
  docTypes.forEach((dt, i) => {
    const got = i < docsReceived;
    documents.push({
      id: uuid(), job_id: jobId, doc_type: dt, version: got ? (dt === "COMMERCIAL_INVOICE" && x.discrepancy ? 2 : 1) : 0, file_name: got ? `${jobNo}_${dt}.pdf` : null,
      size_kb: got ? int(80, 2400) : null, sha256: got ? sha(jobNo + dt) : null, scan_status: got ? (stage === "DOCS_PENDING" && i === docsReceived - 1 ? "PENDING" : "CLEAN") : null,
      asycuda_code: ASY_CODE[dt], status: got ? (reached(job, "DOCS_VERIFIED") ? "VERIFIED" : "RECEIVED") : "MISSING",
      uploaded_by: got ? (i < 3 && direction === "IMPORT" ? U.portal_customer.id : U.doc_compliance.id) : null, uploaded_at: got ? at(-openAge + 1 + i * 0.2) : null,
    });
  });
  if (reached(job, "DOCS_VERIFIED")) {
    const qty = inquiries.at(-1).packages;
    const fields = [
      ["Shipper / exporter name", 1, 1, 1, 1], ["Consignee name", 1, 1, 1, 1], ["Consignee BIN", 1, 1, 1, 1], ["Invoice no. / date", 1, 1, 1, 1],
      ["Currency", 1, 1, 1, 1], ["Total FOB / CIF value", 1, 1, 1, 1], ["Package quantity", qty, qty, qty, x.discrepancy ? qty - 40 : qty],
      ["Gross weight (kg)", gross, gross, gross, gross], ["HS code (8-digit)", hs, hs, hs, hs],
    ].map(([field, lc, inv, pl, bl]) => {
      const show = (v) => (v === 1 ? "✓ consistent" : String(v));
      const match = String(lc) === String(inv) && String(inv) === String(pl) && String(pl) === String(bl);
      return { field, lc: show(lc), invoice: show(inv), packing_list: show(pl), transport_doc: show(bl), match };
    });
    verifications.push({ id: uuid(), job_id: jobId, fields, result: x.discrepancy ? "DISCREPANCY_OPEN" : "PASSED", discrepancy_count: x.discrepancy ? 1 : 0, verified_by: U.doc_compliance.id, verified_at: at(-openAge + 3), waiver_reason: null, waived_by: null });
  }
  tariff.permits.forEach((agency) => {
    if (direction === "EXPORT" && agency !== "EPB") return;
    const approved = reached(job, "DOCS_VERIFIED") && !x.permitQuery;
    permits.push({
      id: uuid(), job_id: jobId, agency, permit_type: permitAgencies.find((a) => a.code === agency).typical, bsw_app_id: `BSW-${agency}-${year}-${pad(int(10000, 99999), 5)}`,
      submitted_at: at(-openAge + 1.5), status: x.permitQuery ? "QUERY" : approved ? "APPROVED" : "SUBMITTED",
      queries: x.permitQuery ? [{ at: at(-1.2), from: agency, text: "Submit phytosanitary certificate original and cold-treatment log for reefer lot." }] : [],
      approved_at: approved ? at(-openAge + 4) : null, valid_from: approved ? dateOnly(-openAge + 4) : null, valid_to: approved ? dateOnly(-openAge + 184) : null, asycuda_transmitted: approved,
    });
  });

  /* --- freight booking & tracking --- */
  if (reached(job, direction === "IMPORT" ? "DOCS_VERIFIED" : "BOOKED") || stage === "DOCS_PENDING" || stage === "OPENED") {
    const vessel = carrier && mode !== "AIR" ? pick(vessels[x.carrier]) : null;
    const flight = mode === "AIR" ? `${x.carrier === "SBC" ? "SB" : "GF"}${int(100, 899)}` : null;
    const booking = {
      id: uuid(), job_id: jobId, carrier_id: carrier?.id ?? null, booking_ref: carrier ? `${x.carrier}${pad(int(1000000, 9999999), 7)}` : null,
      vessel, voyage: vessel ? `${int(100, 450)}${direction === "IMPORT" ? "W" : "E"}` : null, flight_no: flight, pol: origin, pod: dest, etd: etdAt, eta: etaAt ?? at(direction === "EXPORT" ? (x.etd ?? 0) + 24 : 8),
      cutoffs: direction === "EXPORT" && mode !== "LAND" ? { si: at((x.etd ?? 0) - 2.5), vgm: at((x.etd ?? 0) - 2), gate_in: x.cutoffHours ? new Date(NOW + x.cutoffHours * HOUR).toISOString() : at((x.etd ?? 0) - 1.5) } : null,
      freight_terms: serviceLines.includes("FREIGHT") ? "PREPAID" : "COLLECT", free_days: containers.find((c) => c.job_id === jobId)?.negotiated_free_days ?? null,
      status: direction === "EXPORT" ? (reached(job, "SHIPPED") ? "SAILED" : "CONFIRMED") : reached(job, "ARRIVED") ? "ARRIVED" : reached(job, "IN_TRANSIT") || stage === "DOCS_VERIFIED" ? "SAILED" : "CONFIRMED",
      mbl_no: mode !== "AIR" && mode !== "LAND" ? job.transport_doc_no : null, hbl_no: mode === "SEA_LCL" ? `HBL-${jobNo.slice(-5)}-01` : null,
      mawb_no: mode === "AIR" ? job.transport_doc_no : null, hawb_no: mode === "AIR" ? `HAWB-${jobNo.slice(-5)}` : null, consolidation: mode === "SEA_LCL" ? "MBL_HBL" : mode === "AIR" ? "MAWB_HAWB" : null,
    };
    if (mode !== "LAND") bookings.push(booking);

    // tracking events
    const ev = (type, code, description, location, time, cno = null, source = mode === "AIR" ? "IATA" : "DCSA") => events.push({ id: uuid(), job_id: jobId, container_no: cno, event_type: type, code, description, location, event_time: time, source });
    const c0 = jobContainers[0]?.container_no ?? null;
    if (direction === "IMPORT" && reached(job, "IN_TRANSIT") || (direction === "IMPORT" && stage === "DOCS_VERIFIED")) {
      if (mode === "AIR") {
        ev("SHIPMENT", "RCS", "Cargo received from shipper", origin, at(new Date(etdAt).getTime() / DAY - NOW / DAY - 0.5));
        ev("TRANSPORT", "DEP", `Departed on ${flight}`, origin, etdAt);
        if (landingAt) { ev("TRANSPORT", "ARR", `Arrived ${flight}`, dest, landingAt); ev("SHIPMENT", "RCF", "Received at Cargo Village", dest, at(x.landing, 3)); }
      } else if (mode === "LAND") {
        ev("TRANSPORT", "DEPA", "Trucks departed Petrapole", "INCCU", at(x.landing - 0.5));
        ev("TRANSPORT", "ARRI", "Arrived Benapole land port", dest, landingAt);
      } else {
        const etdDay = (new Date(etdAt).getTime() - NOW) / DAY;
        ev("EQUIPMENT", "LOAD", "Loaded on vessel", origin, at(etdDay - 0.3), c0);
        ev("TRANSPORT", "DEPA", `Vessel ${vessel} departed`, origin, etdAt);
        ev("TRANSPORT", "ARRI", `Arrived transshipment port`, "SGSIN", at(etdDay + 7));
        if (stage === "IN_TRANSIT") ev("TRANSPORT", "DEPA", "Departed Singapore — ETA revised +18h", "SGSIN", at(etdDay + 9));
        if (landingAt) {
          ev("TRANSPORT", "ARRI", `Vessel ${vessel} berthed`, dest, at(x.landing, -6));
          jobContainers.forEach((c) => ev("EQUIPMENT", "DISC", "Discharged at terminal (common landing)", dest, landingAt, c.container_no));
        }
      }
    }
    if (direction === "EXPORT") {
      if (reached(job, "STUFFED")) jobContainers.forEach((c) => ev("EQUIPMENT", "STUF", "Stuffed and sealed at factory / ICD", job.origin, at(-openAge + 4), c.container_no));
      if (reached(job, "SHIPPED")) {
        jobContainers.forEach((c) => ev("EQUIPMENT", "GTIN", "Gate-in at port", origin, at((x.etd ?? 0) - 1.6), c.container_no));
        ev("TRANSPORT", "DEPA", mode === "AIR" ? `Departed on ${flight}` : `Vessel ${vessel} departed`, origin, etdAt);
        if ((x.etd ?? 0) < -12) ev("TRANSPORT", "ARRI", "Arrived destination", dest, at((x.etd ?? 0) + (mode === "AIR" ? 1 : 22)));
      }
    }
  }

  /* --- import arrival & customs --- */
  if (direction === "IMPORT" && reached(job, "ARRIVED")) {
    jobContainers.forEach((c) => { c.landed_at = landingAt; c.status = "LANDED"; });
    const pkgs = inquiries.at(-1).packages;
    const fundTotal = r2(est.total + nCont * (16500 + 13800));
    arrivals.push({
      id: uuid(), job_id: jobId, received_at: at(x.landing - 1.5), igm_no: `IGM-${year}-${pad(int(1000, 9999))}`, igm_line: int(1, 380), igm_packages: pkgs - (x.igmShort ?? 0), bl_packages: pkgs,
      consignee_bin_match: true, igm_amendment_needed: !!x.igmShort, do_checklist: ["Original B/L or bank-endorsed copy", "Carrier local charges paid", "Container deposit / guarantee", "Authority letter from consignee"],
      prearrival_fund: { duty_est_bdt: est.total, do_charges_bdt: nCont * 13800, terminal_charges_bdt: nCont * 16500, total_bdt: fundTotal, status: reached(job, "DUTY_PAID") ? "DEPOSITED" : stage === "ARRIVED" ? "REQUESTED" : "DEPOSITED", requested_at: at(x.landing - 1.4) },
    });
  }
  if (direction === "IMPORT" && stage === "IN_TRANSIT") {
    arrivals.push({ id: uuid(), job_id: jobId, received_at: null, igm_no: null, igm_line: null, igm_packages: null, bl_packages: inquiries.at(-1).packages, consignee_bin_match: null, igm_amendment_needed: false, do_checklist: [], prearrival_fund: { duty_est_bdt: est.total, do_charges_bdt: nCont * 13800, terminal_charges_bdt: nCont * 16500, total_bdt: r2(est.total + nCont * 30300), status: "NOT_REQUESTED", requested_at: null } });
  }
  if (reached(job, "GD_FILED") || (direction === "EXPORT" && reached(job, "GD_FILED"))) {
    const port = ports.find((p) => p.code === job.port_code);
    const dd = direction === "IMPORT" ? duty({ fob, freight: freightUsd, insurance: insUsd || r2(fob * 0.01), fx: FX, rates: { ...tariff, at: atFor(importerClass) } }) : null;
    const lodged = direction === "IMPORT" ? at((x.landing ?? -3) + 1.2) : at((x.etd ?? 0) - 3);
    const gd = {
      id: uuid(), job_id: jobId, gd_type: direction === "IMPORT" ? (x.bonded ? "IM7" : "IM4") : "EX1", customs_office_code: port.customs_office_code, customs_office: port.customs_office,
      declarant_code: "AIN-301-0457", reg_year: year, c_number: `C-${pad(int(10000, 99999), 6)}`, cpc: direction === "IMPORT" ? (x.bonded ? "7100" : "4000") : "1000",
      lane: x.lane ?? "GREEN", status: "LODGED", unloaded_at: landingAt, filing_deadline: landingAt ? at(x.landing + 7) : null, lodged_at: lodged,
      assessed_at: null, ooc_at: null, items: [{ line: 1, hs_code: hs, description: x.commodity, packages: inquiries.at(-1).packages, gross_kg: gross, value_usd: fob }],
      cif: { fob_usd: fob, freight_usd: freightUsd, insurance_usd: insUsd || r2(fob * 0.01), insurance_notional: !insUsd, fx: FX },
      duty: dd, importer_class: importerClass, queries: [], provisional: false, provisional_due: null, advance_ruling_ref: null, bsw_clp_codes: permits.filter((p) => p.job_id === jobId).map((p) => p.bsw_app_id),
      delivery_order: null, asycuda_ack: "PROCESSED",
    };
    if (x.lane === "YELLOW") gd.queries.push({ at: at((x.landing ?? -3) + 1.8), by: "Assessing Officer", text: "Provide price-verification references for declared unit value.", response: reached(job, "ASSESSED") ? "Supplier price list and 3 prior B/Es submitted." : null });
    if (x.lane === "RED") gd.queries.push({ at: at((x.landing ?? -3) + 1.6), by: "Examination Officer", text: "Physical examination ordered — 100% scanning of 1x20GP.", response: "Examination completed; quantity tallied." });
    if (reached(job, "ASSESSED")) { gd.status = "ASSESSED"; gd.assessed_at = direction === "IMPORT" ? at((x.landing ?? -3) + 2.1) : at((x.etd ?? 0) - 2.5); }
    if (reached(job, "DUTY_PAID")) gd.status = "PAID";
    if (reached(job, "RELEASED") || reached(job, "SHIPPED")) {
      gd.status = "RELEASED"; gd.ooc_at = direction === "IMPORT" ? at((x.landing ?? -5) + 3.2) : at((x.etd ?? 0) - 2);
      if (direction === "IMPORT" && mode !== "AIR" && mode !== "LAND") gd.delivery_order = { do_no: `DO-${x.carrier}-${pad(int(10000, 99999), 5)}`, issued_at: at((x.landing ?? -5) + 3.4), valid_until: at((x.landing ?? -5) + 3.4 + 7), charges_bdt: nCont * 13800 };
    }
    declarations.push(gd);

    if (direction === "IMPORT" && dd && dd.total > 0 && reached(job, "ASSESSED")) {
      dpSeq++;
      const paid = reached(job, "DUTY_PAID");
      dutyPayments.push({
        id: uuid(), dp_no: `DP-${year}-${pad(dpSeq)}`, job_id: jobId, declaration_id: gd.id, amount_bdt: dd.total, method: dd.total > 1000000 ? "RTGS" : pick(["RTGS", "A_CHALLAN", "PAY_ORDER"]),
        bank: "Sonali Bank, Custom House Branch", rtgs_ref: paid ? `RTGS${pad(int(10000000, 99999999), 8)}` : null, notification_mobile: "+8801711000457",
        bundle: { customs_office_code: gd.customs_office_code, reg_year: year, reg_number: gd.c_number, declarant_code: gd.declarant_code, assessed_amount: dd.total, mobile: "+8801711000457" },
        requested_by: U.cnf_agent.id, requested_at: paid ? at((x.landing ?? -5) + 2.3) : at(-0.15), approved_by: paid ? U.finance_controller.id : null, approved_at: paid ? at((x.landing ?? -5) + 2.5) : null,
        status: paid ? "PAID" : "REQUESTED", gl_posted: paid, interest_accrued_bdt: 0,
      });
    }
  }

  /* --- port release & gate pass --- */
  const released = direction === "IMPORT" && reached(job, "RELEASED");
  if (released && cTypes.length) {
    gpSeq++;
    const gateOut = stage === "RELEASED" ? null : stage === "IN_DELIVERY" ? at(-0.4) : at((x.landing ?? -8) + 5.5);
    gatePasses.push({ id: uuid(), gp_no: `GP-${job.port_code.slice(2)}-${year}-${pad(gpSeq)}`, job_id: jobId, port_code: job.port_code, container_nos: jobContainers.map((c) => c.container_no), issued_at: at((x.landing ?? -6) + 3.8), gate_out_at: gateOut, port_bill_bdt: nCont * 16500, equipment: "Reach stacker + 2 prime movers", status: gateOut ? "USED" : "ISSUED", captured_offline: stage === "IN_DELIVERY" });
    jobContainers.forEach((c) => { if (gateOut) { c.gate_out_at = gateOut; c.status = "GATED_OUT"; } else c.status = "RELEASED"; });
  }

  /* --- transport --- */
  const tripNeeded = (direction === "IMPORT" && reached(job, "IN_DELIVERY")) || (direction === "EXPORT" && reached(job, "STUFFED"));
  if (tripNeeded) {
    const legs = isTruck ? types.length : Math.max(1, jobContainers.length);
    for (let i = 0; i < legs; i++) {
      trpSeq++;
      const delivered = direction === "IMPORT" ? reached(job, "DELIVERED") : true;
      const startDay = direction === "IMPORT" ? (stage === "IN_DELIVERY" ? -0.3 + i * 0.05 : (x.landing ?? -8) + 5.5) : -openAge + 4.5;
      const durH = branchCode === "BNP" ? 8 : mode === "AIR" ? 3 : 10;
      const tripId = uuid();
      const toLoc = direction === "IMPORT" ? (x.warehousing ? "Bonded Warehouse — Mirsharai" : customer.address) : ports.find((p) => p.code === job.origin)?.short ?? job.origin;
      trips.push({
        id: tripId, trip_no: `TRP-${year}-${pad(trpSeq)}`, job_ids: [jobId], container_nos: jobContainers[i] ? [jobContainers[i].container_no] : [], vehicle_id: null, driver_id: null,
        from: direction === "IMPORT" ? ports.find((p) => p.code === job.port_code).short : customer.address, to: toLoc, route: branchCode === "BNP" ? "Benapole → Jashore" : direction === "IMPORT" ? `Chattogram → ${customer.address.split(",").pop().trim()}` : `${customer.address.split(",").pop().trim()} → Chattogram`,
        load_type: "FTL", scheduled_start: at(startDay), scheduled_end: at(startDay, durH), agreed_eta: at(startDay, durH + 2), status: delivered ? "DELIVERED" : i === 0 ? "IN_TRANSIT" : "DISPATCHED",
        challan_no: `CH-${year}-${pad(trpSeq + 2000)}`, gate_pass_no: gatePasses.at(-1)?.job_id === jobId ? gatePasses.at(-1).gp_no : null, seal_no: jobContainers[i]?.seal_no ?? null,
        packages: Math.round(inquiries.at(-1).packages / legs), gross_kg: Math.round(gross / legs), driver_advance_bdt: 6000, advance_settled: delivered && stage !== "DELIVERED",
        alerts: !delivered && i === 0 ? [{ at: at(-0.2), type: "UNPLANNED_STOP", text: `Stopped 42 min at ${branchCode === "BNP" ? "Navaron bazar" : "Sitakunda bypass"} (threshold 30 min)` }] : [],
        checkins: [{ at: at(startDay, 0.5), location: "Departed origin", ...(branchCode === "BNP" ? { lat: 23.04, lng: 88.89 } : { lat: 22.31, lng: 91.8 }) }, ...(delivered || i === 0 ? [{ at: at(startDay, durH / 2), ...(branchCode === "BNP" ? { location: "Mid-route check-in (Jhikargacha)", lat: 23.1, lng: 89.1 } : { location: "Mid-route check-in (Feni)", lat: 23.01, lng: 91.39 }) }] : [])],
        delivered_at: delivered ? at(startDay, durH + (x.podDamage ? 3 : 1)) : null,
      });
      if (delivered || i === 0) {
        ["FUEL", "TOLL", "LABOR", ...(branchCode !== "BNP" ? ["MISC"] : [])].forEach((cat) => {
          expenses.push({ id: uuid(), trip_id: tripId, category: cat, amount_bdt: cat === "FUEL" ? int(5200, 7400) : cat === "TOLL" ? int(450, 1200) : cat === "LABOR" ? int(1200, 2500) : int(200, 600), voucher_photo: cat !== "MISC", note: cat === "TOLL" ? "Meghna–Gumti bridge toll" : null, submitted_by: U.driver.id, submitted_at: at(startDay, durH), status: delivered && stage !== "DELIVERED" ? "APPROVED" : "SUBMITTED", approved_by: delivered && stage !== "DELIVERED" ? U.finance_controller.id : null });
        });
      }
      if (delivered && direction === "IMPORT") {
        const damage = x.podDamage && i === 0;
        pods.push({ id: uuid(), trip_id: tripId, job_id: jobId, recipient_name: customer.contact_person, recipient_id: "Store-in-charge", signed: true, arrival_at: at(startDay, durH + 0.5), unloaded_at: at(startDay, durH + 2), lat: 22.79, lng: 91.62, condition: damage ? "DAMAGE" : "GOOD", remarks: damage ? "Two crates cracked; spindle housing visibly dented. Photographed before signing." : null, photo_count: damage ? 6 : 2, on_time: !damage, captured_offline: idx % 4 === 0 });
      }
    }
  }
  if (direction === "IMPORT" && cTypes.length && reached(job, "DELIVERED")) {
    jobContainers.forEach((c) => {
      const returned = !x.emptyPending;
      if (returned) { c.empty_returned_at = at((x.landing ?? -20) + 8); c.status = "EMPTY_RETURNED"; c.depot = "Karnafuli Container Depot"; }
      else c.status = "DELIVERED";
      emptyReturns.push({ id: uuid(), job_id: jobId, container_no: c.container_no, depot: returned ? "Karnafuli Container Depot" : null, eir_no: returned ? `EIR-${pad(int(100000, 999999), 6)}` : null, returned_at: c.empty_returned_at, deposit_bdt: c.deposit_bdt, deposit_status: returned ? (stage === "CLOSED" ? "REFUNDED" : "REFUND_PENDING") : "HELD", deduction_bdt: 0 });
    });
  }

  /* --- job costing (estimate vs actual) --- */
  const actualFactor = x.golden === "TC2" ? 1 : 1 + (rnd() - 0.4) * 0.1;
  const cats = ["FREIGHT", "PORT_TERMINAL", "CUSTOMS_DUTY", "TRANSPORT", "WAREHOUSING", "LABOR", "DEMURRAGE_DETENTION", "MISC"];
  const costLines = cats.map((cat) => {
    const estimated = r2(lines.filter((l) => l.category === cat).reduce((s, l) => s + l.buy_bdt, 0));
    let actual = 0;
    const progress = (direction === "IMPORT" ? IMPORT_FLOW : EXPORT_FLOW).indexOf(stage) / ((direction === "IMPORT" ? IMPORT_FLOW : EXPORT_FLOW).length - 1);
    if (cat === "CUSTOMS_DUTY") actual = reached(job, "DUTY_PAID") ? estimated : 0;
    else if (cat === "DEMURRAGE_DETENTION") actual = x.emptyPending ? 23180 : 0;
    else if (cat === "LABOR") actual = progress > 0.6 && direction === "IMPORT" ? 4500 : 0;
    else actual = progress > 0.5 ? r2(estimated * (cat === "TRANSPORT" && x.podDamage ? 1.12 : actualFactor)) : 0;
    const over = estimated > 0 ? actual - estimated : actual;
    const flagged = (estimated > 0 && over / estimated > 0.05) || over > 10000 || (cat === "DEMURRAGE_DETENTION" && actual > 0);
    return { category: cat, estimated_bdt: estimated, actual_bdt: r2(actual), status: flagged ? (stage === "CLOSED" ? "APPROVED" : "OVERRUN_PENDING_APPROVAL") : "OK", approved_by: flagged && stage === "CLOSED" ? U.branch_manager.id : null };
  });
  jobCosts.push({ job_id: jobId, lines: costLines, revenue_estimate_bdt: totalSell, close_requested_by: stage === "BILLED" && idx % 2 === 0 ? U.operations.id : null, close_requested_at: stage === "BILLED" && idx % 2 === 0 ? at(-1) : null });

  /* --- invoicing / AR --- */
  const billable = reached(job, "BILLED") || (direction === "IMPORT" && stage === "DELIVERED");
  if (billable) {
    invSeq++;
    let secA, secB;
    if (x.goldenInvoice) {
      secA = [
        { description: "Customs duty & taxes — B/E " + "C-" + "assessed (TC2)", amount: 367189.44, receipt_ref: "RTGS / A-Challan" },
        { description: "Chattogram Port charges (CPA bill)", amount: 186450.0, receipt_ref: "CPA bill" },
        { description: "Shipping line DO & local charges", amount: 152337.7, receipt_ref: "Carrier MR" },
        { description: "Off-dock / CFS handling", amount: 96500.0, receipt_ref: "CFS bill" },
        { description: "Port labour & handling", amount: 35000.0, receipt_ref: "Labour co-op MR" },
        { description: "BSW / agency fees", amount: 3000.0, receipt_ref: "BSW receipt" },
      ];
      secB = [
        { description: "C&F agency commission", service_code: "S015.20", amount: 30000, vat_rate: 15 },
        { description: "Freight forwarding service", service_code: "S015.10", amount: 18000, vat_rate: 15 },
        { description: "Inland transport (Chattogram → Sitakunda)", service_code: "S048.00", amount: 30000, vat_rate: 15 },
      ];
    } else {
      secA = lines.filter((l) => l.is_reimbursable).map((l) => ({ description: l.description.replace("(est., ", "(").replace(" (est.)", "").replace(" (est.", " ("), amount: l.category === "CUSTOMS_DUTY" ? (declarations.find((d) => d.job_id === jobId)?.duty?.total ?? l.sell_bdt) : l.sell_bdt, receipt_ref: l.category === "CUSTOMS_DUTY" ? "RTGS receipt" : "Third-party bill" }));
      if (direction === "EXPORT" && secA.length === 0) secA.push({ description: "Port gate-in & THC", amount: nCont * 9800, receipt_ref: "Port bill" });
      secB = taxable.map((l) => ({ description: l.description, service_code: l.service_code ?? "S015.20", amount: Math.round(l.sell_bdt), vat_rate: direction === "EXPORT" && l.category === "FREIGHT" ? 0 : 15 }));
    }
    secB.forEach((l) => (l.vat = r2((l.amount * l.vat_rate) / 100)));
    const totA = r2(secA.reduce((s, l) => s + l.amount, 0));
    const totB = r2(secB.reduce((s, l) => s + l.amount, 0));
    const vat = r2(secB.reduce((s, l) => s + l.vat, 0));
    const finalized = reached(job, "BILLED");
    const issuedDays = stage === "CLOSED" ? -openAge + 28 : stage === "BILLED" ? (x.goldenInvoice ? -12 : -openAge + 30) : null;
    const issuedAt = finalized ? at(issuedDays) : null;
    const fy = "2026-27";
    const serial = finalized ? `${branchCode}/${fy}/${pad(++mushakSeq[branchCode], 6)}` : null;
    const grand = r2(totA + totB + vat);
    const inv = {
      id: uuid(), inv_no: `INV-${year}-${pad(invSeq)}`, job_id: jobId, customer_id: customer.id, branch_id: branch.id, status: finalized ? "FINALIZED" : "DRAFT", mushak_serial: serial,
      issued_at: issuedAt, due_date: finalized ? at(issuedDays + customer.payment_terms_days).slice(0, 10) : null, vat_mode: "EXCLUSIVE", section_a: secA, section_b: secB,
      totals: { reimbursable: totA, service: totB, vat, grand }, vds_applicable: customer.tier === "A", buyer_bin: customer.bin_no, paid_bdt: 0,
      created_by: U.accounts.id, created_at: finalized ? at(issuedDays - 1) : at(-1), finalized_by: finalized ? U.finance_controller.id : null, pdf_archived: finalized,
    };
    if (finalized) {
      const paidRatio = stage === "CLOSED" ? 1 : x.goldenInvoice ? 0.5 : custKey === "nilkantha" ? 0 : 0.3;
      inv.paid_bdt = r2(grand * paidRatio);
      if (inv.paid_bdt > 0) {
        mrSeq++;
        receipts.push({ id: uuid(), mr_no: `MR-${year}-${pad(mrSeq)}`, customer_id: customer.id, invoice_ids: [inv.id], amount_bdt: inv.paid_bdt, method: pick(["BANK_TRANSFER", "PAY_ORDER", "CHEQUE"]), reference: `REF${pad(int(100000, 999999), 6)}`, received_at: at(issuedDays + int(5, 20)), vds_certificate: inv.vds_applicable ? `VDS-${pad(int(1000, 9999))}` : null, tds_certificate: null, created_by: U.accounts.id });
      }
    }
    invoices.push(inv);
  }

  /* --- vendor bills (AP, 3-way match) --- */
  if (reached(job, direction === "IMPORT" ? "IN_DELIVERY" : "STUFFED")) {
    const truck = vend[branchCode === "BNP" ? "BHM" : branchCode === "DHK" ? "SGC" : "RTA"];
    const amt = r2(lines.find((l) => l.category === "TRANSPORT").buy_bdt * (x.podDamage ? 1.12 : 1));
    const delivered = direction === "IMPORT" ? reached(job, "DELIVERED") : true;
    vbSeq++;
    const status = stage === "CLOSED" ? "PAID" : delivered ? (idx % 2 ? "VERIFIED" : "APPROVED") : "RECEIVED";
    vendorBills.push({ id: uuid(), bill_no: `VB-${year}-${pad(vbSeq)}`, vendor_id: truck.id, vendor_ref: `${truck.code}/${pad(int(100, 999), 3)}`, job_id: jobId, trip_ids: trips.filter((t) => t.job_ids.includes(jobId)).map((t) => t.id), description: "Trip hire charges", amount_bdt: amt, tds_bdt: r2(amt * 0.05), vds_bdt: r2(amt * 0.1), net_payable_bdt: r2(amt * 0.85), match: { rate_card: true, execution: delivered, bill: true }, status, prepared_by: U.transport_mgr.id, prepared_at: at(-int(1, 6)), approved_by: status === "APPROVED" || status === "PAID" ? U.finance_controller.id : null, voucher_no: status === "PAID" ? `PV-${year}-${pad(vbSeq + 300)}` : null, received_at: at(-int(2, 8)) });
    if (carrier && direction === "IMPORT" && reached(job, "RELEASED")) {
      vbSeq++;
      const am = nCont * 13800;
      vendorBills.push({ id: uuid(), bill_no: `VB-${year}-${pad(vbSeq)}`, vendor_id: carrier.id, vendor_ref: `${carrier.code}-LC-${pad(int(1000, 9999))}`, job_id: jobId, trip_ids: [], description: "DO & local charges", amount_bdt: am, tds_bdt: 0, vds_bdt: 0, net_payable_bdt: am, match: { rate_card: true, execution: true, bill: true }, status: "PAID", prepared_by: U.accounts.id, prepared_at: at((x.landing ?? -5) + 3), approved_by: U.finance_controller.id, voucher_no: `PV-${year}-${pad(vbSeq + 300)}`, received_at: at((x.landing ?? -5) + 3) });
    }
  }

  /* --- claims & feedback --- */
  if (x.podDamage) {
    clmSeq++;
    claims.push({ id: uuid(), claim_no: `CLM-${year}-${pad(clmSeq, 3)}`, job_id: jobId, type: "CARGO_DAMAGE", source: "E_POD", claimed_bdt: 412000, recovered_bdt: 0, counterparty: "Mohona General Insurance Co.", status: "SURVEY", opened_at: at(-3), limitation_date: dateOnly(-3 + 365 * 3), survey_report: "Surveyor appointed (Ref MGI/SV/2026/118). Visit scheduled 2026-12-04.", correspondence: 3 });
  }
  if (stage === "CLOSED" || (direction === "IMPORT" && reached(job, "DELIVERED"))) {
    const bad = x.podDamage || custKey === "hijol";
    feedback.push({ id: uuid(), job_id: jobId, customer_id: customer.id, csat: bad ? 2 : int(4, 5), nps: bad ? 4 : int(8, 10), root_cause: x.podDamage ? "CARGO_DAMAGE" : custKey === "hijol" ? "DELAY" : null, comment: x.podDamage ? "Damaged crates on delivery; need faster claim follow-up." : custKey === "hijol" ? "Clearance took 2 days longer than promised." : pick(["Smooth clearance, good updates.", "Driver was courteous, delivery on time.", "Good coordination on documents."]), submitted_at: at(-int(1, 20)), channel: pick(["EMAIL", "PORTAL", "WHATSAPP"]), capa: bad ? { action: x.podDamage ? "Review lashing/loading SOP for machinery crates; brief Rahman Transport." : "Add Day-3 GD-deadline escalation for Benapole jobs.", owner_id: U.operations.id, due: dateOnly(7), status: "OPEN" } : null });
  }
  if (stage === "CLOSED") { job.closed_at = at(-openAge + 40); }
});

/* Extra open-pipeline inquiries (not yet converted) */
const extraInq = [
  ["doyel", "IMPORT", "AIR", "CNSHA", "BDDAC", "85176200", "Wi-Fi access points", "NEW", 14000],
  ["shapla", "IMPORT", "SEA_FCL", "CNNGB", "BDCGP", "85166000", "Rice cookers", "COSTING", 22000],
  ["kashful", "IMPORT", "SEA_FCL", "CNTSN", "BDCGP", "72085100", "Steel plates 20 mm", "QUOTED", 96000],
  ["nilkantha", "EXPORT", "SEA_FCL", "BDCGP", "DEHAM", "61091000", "Polo shirts (RMG)", "QUOTED", 132000],
  ["hijol", "IMPORT", "LAND", "INCCU", "BDBEN", "07031019", "Onions — second lot", "QUOTED", 21000],
  ["palash", "IMPORT", "SEA_FCL", "CNTAO", "BDCGP", "40111000", "Light-truck tyres", "LOST", 33000],
  ["krishnachura", "IMPORT", "SEA_FCL", "NZAKL", "BDCGP", "04021000", "Full-cream milk powder", "COSTING", 64000],
  [null, "EXPORT", "AIR", "BDDAC", "USNYC", "62034200", "Woven shorts (new lead)", "NEW", 26000],
];
extraInq.forEach(([key, direction, mode, origin, dest, hs, commodity, status, val], i) => {
  inqSeq++;
  const c = key ? cust[key] : null;
  const id = uuid();
  const gross = mode === "AIR" ? int(300, 900) : mode === "LAND" ? 36000 : int(18000, 40000);
  const cbm = mode === "AIR" ? r2(gross / 150) : mode === "LAND" ? 96 : 58;
  const vol = mode === "AIR" ? r2(cbm * 166.67) : null;
  inquiries.push({ id, inq_no: `INQ-2026-${pad(inqSeq)}`, customer_id: c?.id ?? null, lead_name: c ? null : "Aurora Fashions (lead)", branch_id: c?.branch_id ?? br.DHK.id, direction, mode, incoterm: direction === "EXPORT" ? "FOB" : "FOB", origin, destination: dest, commodity, hs_code: hs, packages: int(40, 900), gross_weight_kg: gross, net_weight_kg: Math.round(gross * 0.93), volume_cbm: cbm, volumetric_weight_kg: vol, chargeable_weight_kg: vol ? Math.max(gross, vol) : null, containers: mode === "SEA_FCL" ? [{ type: "40HC", count: i % 2 ? 2 : 1 }] : [], warehousing: false, bonded: key === "nilkantha", cargo_value_usd: val, status, created_by: U.sales_cs.id, created_at: at(-int(1, 9)), notes: status === "LOST" ? "Lost on price — competitor quoted BDT 9k lower on transport." : null, quotation_id: null });
  if (["COSTING", "QUOTED", "LOST"].includes(status)) {
    const fr = mode === "AIR" ? (vol ?? gross) * 2.2 * FX : mode === "LAND" ? 0 : 1650 * FX;
    const below = key === "kashful"; // SOD-01: below-floor margin awaiting approval
    const lns = [
      ...(fr ? [{ id: uuid(), category: "FREIGHT", description: `Freight ${origin}→${dest}`, vendor_id: vend.BOL.id, buy_currency: "USD", buy_amount: r2(fr / FX), fx_rate: FX, buy_bdt: r2(fr), sell_bdt: r2(fr * (below ? 1.03 : 1.1)), is_reimbursable: false, service_code: "S015.10" }] : []),
      { id: uuid(), category: "PORT_TERMINAL", description: "Port / terminal charges (est.)", vendor_id: null, buy_currency: "BDT", buy_amount: 30300, fx_rate: 1, buy_bdt: 30300, sell_bdt: 30300, is_reimbursable: true, service_code: null },
      { id: uuid(), category: "CNF_SERVICE", description: "C&F agency service", vendor_id: null, buy_currency: "BDT", buy_amount: 0, fx_rate: 1, buy_bdt: 0, sell_bdt: below ? 9000 : 22000, is_reimbursable: false, service_code: "S015.20" },
      { id: uuid(), category: "TRANSPORT", description: "Inland transport", vendor_id: vend.RTA.id, buy_currency: "BDT", buy_amount: 28500, fx_rate: 1, buy_bdt: 28500, sell_bdt: below ? 29000 : 33000, is_reimbursable: false, service_code: "S048.00" },
    ];
    const tx = lns.filter((l) => !l.is_reimbursable);
    const m = r2(tx.reduce((s, l) => s + l.sell_bdt - l.buy_bdt, 0));
    const ss = r2(tx.reduce((s, l) => s + l.sell_bdt, 0));
    const csId = uuid();
    costSheets.push({ id: csId, cs_no: `CS-2026-${pad(inqSeq)}`, inquiry_id: id, version: below ? 2 : 1, lines: lns, total_buy_bdt: r2(lns.reduce((s, l) => s + l.buy_bdt, 0)), total_sell_bdt: r2(lns.reduce((s, l) => s + l.sell_bdt, 0)), margin_bdt: m, margin_pct: r2((m / ss) * 100), min_margin_pct: 12, status: below ? "PENDING_APPROVAL" : status === "COSTING" ? "DRAFT" : "APPROVED", created_by: U.pricing.id, created_at: at(-int(1, 5)), approved_by: status === "QUOTED" && !below ? U.branch_manager.id : null, approved_at: null, fx_rate_usd: FX, approval_reason: below ? "Customer benchmarked a competitor; strategic account renewal." : null });
    if (status !== "COSTING" && !below) {
      qtSeq++;
      const re = 30300;
      quotations.push({ id: uuid(), qt_no: `QT-2026-${pad(qtSeq)}-v${key === "nilkantha" ? 2 : 1}`, inquiry_id: id, cost_sheet_id: csId, customer_id: c?.id ?? null, version: key === "nilkantha" ? 2 : 1, valid_until: dateOnly(int(3, 12)), payment_terms: `${c?.payment_terms_days ?? 30} days from invoice`, vat_mode: "EXCLUSIVE", free_time_days: 14, reimbursable_estimate_bdt: re, service_fee_bdt: ss, vat_bdt: r2(ss * 0.15), total_bdt: r2(re + ss * 1.15), status: status === "LOST" ? "LOST" : key === "nilkantha" ? "NEGOTIATION" : "SENT", sent_at: at(-int(1, 4)), decided_at: status === "LOST" ? at(-1) : null, work_order_no: null, created_by: U.sales_cs.id, credit_gate: key === "hijol" ? "BLOCKED" : "PASSED" });
      inquiries.at(-1).quotation_id = quotations.at(-1).id;
    }
  }
});

/* An overdue older invoice for Hijol to trip the credit gate (ageing > stop threshold) */
invSeq++;
{
  const hijol = cust.hijol;
  const closedJob = jobs.find((j) => j.customer_id === hijol.id && j.stage === "CLOSED");
  const secA = [{ description: "Customs duty & taxes", amount: 612400, receipt_ref: "RTGS receipt" }, { description: "Port charges", amount: 49500, receipt_ref: "CPA bill" }];
  const secB = [{ description: "C&F agency service", service_code: "S015.20", amount: 30000, vat_rate: 15, vat: 4500 }, { description: "Inland transport", service_code: "S048.00", amount: 99000, vat_rate: 15, vat: 14850 }];
  const grand = 612400 + 49500 + 30000 + 99000 + 4500 + 14850;
  invoices.push({ id: uuid(), inv_no: `INV-2026-${pad(invSeq)}`, job_id: closedJob.id, customer_id: hijol.id, branch_id: br.BNP.id, status: "FINALIZED", mushak_serial: `BNP/2026-27/${pad(++mushakSeq.BNP, 6)}`, issued_at: at(-71), due_date: at(-56).slice(0, 10), vat_mode: "EXCLUSIVE", section_a: secA, section_b: secB, totals: { reimbursable: 661900, service: 129000, vat: 19350, grand }, vds_applicable: false, buyer_bin: hijol.bin_no, paid_bdt: 250000, created_by: U.accounts.id, created_at: at(-72), finalized_by: U.finance_controller.id, pdf_archived: true, note: "Supplementary bill — demurrage & re-handling" });
  mrSeq++;
  receipts.push({ id: uuid(), mr_no: `MR-2026-${pad(mrSeq)}`, customer_id: hijol.id, invoice_ids: [invoices.at(-1).id], amount_bdt: 250000, method: "CHEQUE", reference: "CHQ 448812", received_at: at(-40), vds_certificate: null, tds_certificate: null, created_by: U.accounts.id });
}
creditNotes.push({ id: uuid(), cn_no: "CN-2026-0007", type: "CREDIT", invoice_id: invoices.find((i) => i.status === "FINALIZED" && i.customer_id === cust.doyel.id)?.id ?? invoices[0].id, amount_bdt: 4600, vat_bdt: 690, reason: "Duplicate courier charge billed", status: "PENDING_APPROVAL", requested_by: U.accounts.id, requested_at: at(-0.8), approved_by: null });

/* Customer advances recorded against active jobs */
[["shapla", 1500000, -4], ["krishnachura", 900000, -2]].forEach(([k, amt, d]) => {
  mrSeq++;
  receipts.push({ id: uuid(), mr_no: `MR-2026-${pad(mrSeq)}`, customer_id: cust[k].id, invoice_ids: [], amount_bdt: amt, method: "PAY_ORDER", reference: `PO-${pad(int(100000, 999999), 6)}`, received_at: at(d), vds_certificate: null, tds_certificate: null, created_by: U.accounts.id, type: "JOB_ADVANCE", job_id: jobs.find((j) => j.customer_id === cust[k].id && j.stage !== "CLOSED" && j.direction === "IMPORT")?.id ?? null });
});

/* ------------------------------------------------------------------ */
/* fleet, HR                                                            */
/* ------------------------------------------------------------------ */
const vehicleSeeds = [
  ["Chatta Metro-Ta 11-4521", "PRIME_MOVER", "OWNED", 40, 190, 230, 260, 300],
  ["Chatta Metro-Ta 11-4522", "PRIME_MOVER", "OWNED", 40, 12, 120, 140, 160],
  ["Chatta Metro-Ta 11-6730", "PRIME_MOVER", "OWNED", 40, -3, 75, 98, 150],
  ["Dhaka Metro-Ta 18-2290", "COVERED_VAN", "OWNED", 7.5, 210, 40, 210, 90],
  ["Dhaka Metro-Ta 18-2291", "COVERED_VAN", "OWNED", 7.5, 150, 9, 180, 200],
  ["Chatta Metro-Ta 14-1188", "REEFER", "OWNED", 20, 98, 160, 6, 120],
  ["Chatta Metro-Ta 11-9015", "TRUCK", "OWNED", 15, 260, 260, 300, 240],
  ["Jashore-Ta 11-0457", "TRUCK", "HIRED", 15, 120, 120, 120, 120],
  ["Chatta Metro-Ta 11-7766", "PRIME_MOVER", "HIRED", 40, 80, 100, 140, 160],
  ["MV Shapnil-2 (Barge)", "BARGE", "OWNED", 650, 280, 280, 200, 280],
];
const vehicles = vehicleSeeds.map(([reg, type, own, cap, fit, tax, permit, ins], i) => ({
  id: uuid(), reg_no: reg, type, ownership: own, vendor_id: own === "HIRED" ? (reg.startsWith("Jashore") ? vend.BHM.id : vend.RTA.id) : null, capacity_ton: cap,
  brta_fitness_expiry: dateOnly(fit), tax_token_expiry: dateOnly(tax), route_permit_expiry: dateOnly(permit), insurance_expiry: dateOnly(ins),
  linked_bin: own === "OWNED" ? br.CTG.bin_no : null, odometer_km: int(42000, 310000), last_service_km: 0, next_service_km: 0, fuel_kmpl: type === "BARGE" ? null : r2(type === "PRIME_MOVER" ? 2.6 + rnd() * 0.6 : 4 + rnd() * 2),
  fuel_anomaly: i === 1, status: fit < 0 ? "BLOCKED" : i === 4 ? "IN_MAINTENANCE" : "AVAILABLE", gps_device: type === "BARGE" ? null : `GPS-${pad(int(1000, 9999))}`,
}));
vehicles.forEach((v) => { v.last_service_km = v.odometer_km - int(2000, 9000); v.next_service_km = v.last_service_km + 10000; });

const empSeeds = [
  ...users.filter((u) => u.account_class === "INTERNAL" && u.role_id !== "driver").map((u) => [u.name, u.title, u.role_id, "STAFF"]),
  ["Abdul Karim", "Driver — Prime Mover", "driver", "DRIVER"], ["Nurul Islam", "Driver — Prime Mover", null, "DRIVER"], ["Shafiqul Haque", "Driver — Covered Van", null, "DRIVER"],
  ["Monir Hossain", "Driver — Reefer", null, "DRIVER"], ["Babul Mia", "Driver — Truck", null, "DRIVER"],
  ["Rubel Hossain", "Warehouse Labour", null, "WAREHOUSE_LABOR"], ["Sohel Rana", "Forklift Operator", null, "WAREHOUSE_LABOR"], ["Ayesha Siddika", "Inventory Clerk", null, "WAREHOUSE_LABOR"],
];
const employees = empSeeds.map(([name, designation, role, type], i) => ({
  id: uuid(), emp_no: `EMP-${pad(i + 101, 4)}`, name, designation, department: type === "DRIVER" ? "Transport" : type === "WAREHOUSE_LABOR" ? "Warehouse" : role?.includes("finance") || role === "accounts" ? "Finance & Accounts" : role === "hr_payroll" ? "HR" : role === "auditor" ? "Internal Audit" : "Operations",
  branch_id: type === "STAFF" ? users.find((u) => u.name === name)?.branch_ids[0] ?? br.DHK.id : br.CTG.id, type, user_id: users.find((u) => u.name === name)?.id ?? null,
  join_date: `20${int(15, 24)}-${pad(int(1, 12), 2)}-01`, gross_salary_bdt: type === "DRIVER" ? int(26, 34) * 1000 : type === "WAREHOUSE_LABOR" ? int(17, 24) * 1000 : role === "management" ? 420000 : role === "finance_controller" ? 260000 : int(45, 140) * 1000,
  bank_account: `${pad(int(1000, 9999))}-${pad(int(10000000, 99999999), 8)}`, status: "ACTIVE",
  licence_no: type === "DRIVER" ? `DK${pad(int(1000000, 9999999), 7)}` : null, licence_expiry: type === "DRIVER" ? dateOnly(i % 5 === 2 ? 11 : int(120, 900)) : null,
  attendance: { present: int(20, 25), leave: int(0, 2), absent: int(0, 1) }, biometric_enrolled: true, biometric_purge_at: null,
}));
employees.push({ id: uuid(), emp_no: "EMP-0098", name: "Kawsar Ahmed", designation: "Driver — Truck", department: "Transport", branch_id: br.CTG.id, type: "DRIVER", user_id: null, join_date: "2021-03-01", gross_salary_bdt: 28000, bank_account: "2201-55418812", status: "TERMINATED", licence_no: "DK4471120", licence_expiry: "2027-02-11", attendance: { present: 0, leave: 0, absent: 0 }, biometric_enrolled: false, biometric_purge_at: at(-9) });
const drivers = employees.filter((e) => e.type === "DRIVER" && e.status === "ACTIVE");

// assign vehicles & drivers to trips; keep owned-vehicle schedules non-overlapping
const busy = new Map();
trips.forEach((t, i) => {
  const s = new Date(t.scheduled_start).getTime(), e = new Date(t.scheduled_end).getTime();
  const fleet = vehicles.filter((v) => v.type !== "BARGE" && v.status !== "BLOCKED");
  const v = fleet.find((veh) => !(busy.get(veh.id) ?? []).some(([a, b]) => s < b && a < e)) ?? fleet[i % fleet.length];
  busy.set(v.id, [...(busy.get(v.id) ?? []), [s, e]]);
  t.vehicle_id = v.id;
  t.driver_id = t.status === "IN_TRANSIT" && !trips.some((x) => x.status === "IN_TRANSIT" && x.driver_id === drivers[0].id) ? drivers[0].id : drivers[(i % (drivers.length - 1)) + 1].id;
});
// a planned trip for tomorrow (shows on the dispatch board)
{
  const j = jobs.find((x) => x.stage === "RELEASED" && x.mode === "SEA_FCL");
  trpSeq++;
  trips.push({ id: uuid(), trip_no: `TRP-2026-${pad(trpSeq)}`, job_ids: [j.id], container_nos: containers.filter((c) => c.job_id === j.id).map((c) => c.container_no), vehicle_id: vehicles[0].id, driver_id: drivers[1].id, from: "Chattogram Port", to: "Khatunganj, Chattogram", route: "Port → Khatunganj", load_type: "MULTI_DROP", scheduled_start: at(1), scheduled_end: at(1, 6), agreed_eta: at(1, 7), status: "PLANNED", challan_no: null, gate_pass_no: gatePasses.find((g) => g.job_id === j.id)?.gp_no ?? null, seal_no: null, packages: j.packages, gross_kg: j.gross_weight_kg, driver_advance_bdt: 5000, advance_settled: false, alerts: [], checkins: [], delivered_at: null });
}

const payrollRuns = ["2026-09", "2026-10", "2026-11"].map((period, k) => {
  const linesP = employees.filter((e) => e.status === "ACTIVE").map((e) => {
    const allowance = e.type === "DRIVER" ? int(3, 9) * 500 : 0;
    const incentive = k === 2 && e.type === "STAFF" && rnd() > 0.7 ? 5000 : 0;
    const gross = e.gross_salary_bdt + allowance + incentive;
    const tds = gross > 60000 ? r2(gross * 0.05) : 0;
    return { employee_id: e.id, basic_gross: e.gross_salary_bdt, trip_allowance: allowance, incentive, gross, tds, net: r2(gross - tds) };
  });
  return { id: uuid(), period, status: k === 2 ? "PENDING_APPROVAL" : "DISBURSED", lines: linesP, totals: { gross: r2(linesP.reduce((s, l) => s + l.gross, 0)), tds: r2(linesP.reduce((s, l) => s + l.tds, 0)), net: r2(linesP.reduce((s, l) => s + l.net, 0)) }, prepared_by: U.hr_payroll.id, approved_by: k === 2 ? null : U.finance_controller.id, disbursed_at: k === 2 ? null : `${period}-28T06:00:00.000Z` };
});

const maintenanceLogs = vehicles.filter((v) => v.type !== "BARGE").slice(0, 6).map((v, i) => ({ id: uuid(), vehicle_id: v.id, date: dateOnly(-int(5, 80)), type: pick(["PREVENTIVE", "TYRE", "BRAKE", "ENGINE"]), odometer_km: v.last_service_km, cost_bdt: int(6, 48) * 1000, workshop: pick(["Kadamtoli Auto Works", "Tejgaon Diesel Service", "Fleet in-house bay"]), notes: i === 1 ? "Fuel efficiency dropped 18% vs 90-day mean — injector check" : null }));
const fuelLogs = vehicles.filter((v) => v.type !== "BARGE").flatMap((v) => Array.from({ length: 3 }, (_, k) => ({ id: uuid(), vehicle_id: v.id, date: dateOnly(-k * 9 - int(0, 3)), litres: int(80, 260), amount_bdt: 0, km_since_last: 0, kmpl: 0 }))).map((f) => { f.amount_bdt = f.litres * 114; f.km_since_last = Math.round(f.litres * (2.4 + rnd() * 2.6)); f.kmpl = r2(f.km_since_last / f.litres); return f; });

/* ------------------------------------------------------------------ */
/* warehousing                                                          */
/* ------------------------------------------------------------------ */
const warehouses = [
  { id: uuid(), code: "WH-CTG-SBW", name: "Mirsharai Special Bonded Warehouse", type: "SBW", branch_id: br.CTG.id, address: "Mirsharai EZ access road, Chattogram", capacity_sqft: 42000, capacity_cbm: 9800, pallet_slots: 1800, occupied_slots: 1312, bond_licence_no: "CBMS/SBW/CTG/2024/0187", bond_licence_expiry: "2027-08-31", compliance: { area_ok: true, lease_until: "2031-06-30", guarantee_limit_bdt: 50000000, machinery_notice_due: null, ownership_change_notice_due: null, audited_years: 2 }, customers: ["nilkantha", "kadam"] },
  { id: uuid(), code: "WH-CTG-GEN", name: "Patenga General Warehouse", type: "GENERAL", branch_id: br.CTG.id, address: "North Patenga, Chattogram", capacity_sqft: 28000, capacity_cbm: 6400, pallet_slots: 1200, occupied_slots: 1046, bond_licence_no: null, bond_licence_expiry: null, compliance: { area_ok: true, lease_until: "2028-12-31", guarantee_limit_bdt: null, machinery_notice_due: dateOnly(18), ownership_change_notice_due: null, audited_years: null }, customers: ["shapla", "krishnachura"] },
  { id: uuid(), code: "WH-DHK-GEN", name: "Tongi Distribution Hub", type: "GENERAL", branch_id: br.DHK.id, address: "Tongi I/A, Gazipur", capacity_sqft: 18000, capacity_cbm: 4100, pallet_slots: 760, occupied_slots: 402, bond_licence_no: null, bond_licence_expiry: null, compliance: { area_ok: true, lease_until: "2027-03-31", guarantee_limit_bdt: null, machinery_notice_due: null, ownership_change_notice_due: null, audited_years: null }, customers: ["doyel", "shimul"] },
];
const wh = Object.fromEntries(warehouses.map((w) => [w.code, w]));
users.find((u) => u.role_id === "warehouse_mgr").warehouse_ids = warehouses.map((w) => w.id);

const lot = (w, k, sku, description, qty, uom, bin, bonded, rDays, expiry, status = "AVAILABLE") => ({ id: uuid(), warehouse_id: wh[w].id, customer_id: cust[k].id, sku, description, lot_no: `LOT-${pad(int(10000, 99999), 5)}`, qty_on_hand: qty, uom, bin, is_bonded: bonded, received_at: at(rDays), expiry_date: expiry, status });
const inventory = [
  lot("WH-CTG-SBW", "kadam", "YRN-PC-30S", "Polyester-cotton yarn 30s (bonded)", 38400, "KG", "A-01-03-B", true, -3, null),
  lot("WH-CTG-SBW", "kadam", "YRN-PC-40S", "Polyester-cotton yarn 40s (bonded)", 21600, "KG", "A-01-04-A", true, -21, null),
  lot("WH-CTG-SBW", "nilkantha", "FAB-SJ-180", "Single jersey fabric 180 GSM (bonded)", 52000, "M", "B-02-01-C", true, -34, null),
  lot("WH-CTG-SBW", "nilkantha", "ACC-BTN-18L", "Polyester buttons 18L (bonded accessories)", 640000, "PCS", "C-05-02-A", true, -48, null),
  lot("WH-CTG-SBW", "nilkantha", "CTN-EXP-5PLY", "Export cartons 5-ply", 8200, "PCS", "D-01-01-A", true, -12, null),
  lot("WH-CTG-GEN", "shapla", "NDL-SEAS-01", "Noodle seasoning premix, 20 kg drums", 1840, "DRUM", "G-03-02-B", false, -9, dateOnly(74)),
  lot("WH-CTG-GEN", "shapla", "OVN-EC-28L", "Electric ovens 28 L (cartons)", 620, "CTN", "G-01-01-A", false, -40, null),
  lot("WH-CTG-GEN", "krishnachura", "MLK-SMP-25", "Skimmed milk powder 25 kg", 1960, "BAG", "G-04-01-A", false, -5, dateOnly(41)),
  lot("WH-CTG-GEN", "krishnachura", "MLK-SMP-25", "Skimmed milk powder 25 kg (damaged, wet)", 24, "BAG", "Q-01-01-A", false, -5, dateOnly(41), "QUARANTINE"),
  lot("WH-DHK-GEN", "doyel", "NET-SW-24P", "24-port network switches", 340, "CTN", "T-02-03-A", false, -26, null),
  lot("WH-DHK-GEN", "shimul", "API-MET-25", "Metformin HCl API 25 kg", 180, "DRUM", "T-05-01-A", false, -60, dateOnly(26)),
  lot("WH-DHK-GEN", "shimul", "TAB-ONC-10", "Oncology tablets (2–8 °C)", 96, "CTN", "T-COLD-01", false, -2, dateOnly(212), "RESERVED"),
];
const kadamYarnJob = jobs.find((j) => j.customer_id === cust.kadam.id && j.hs_code === "55095300");
const grns = [
  { id: uuid(), grn_no: "GRN-SBW-2026-0091", warehouse_id: wh["WH-CTG-SBW"].id, job_id: kadamYarnJob.id, customer_id: cust.kadam.id, received_at: at(-3), reference: "B/E IM7 + Challan CH-2026-2" , lines: [{ sku: "YRN-PC-30S", description: "Polyester-cotton yarn 30s", expected: 38800, received: 38400, uom: "KG", lot_no: inventory[0].lot_no, expiry: null, bin: "A-01-03-B", damage: "400 kg short — 8 bags not received (seal intact; shipper short-load suspected)" }], status: "VARIANCE_REVIEW", received_by: U.warehouse_mgr.id },
  { id: uuid(), grn_no: "GRN-GEN-2026-0233", warehouse_id: wh["WH-CTG-GEN"].id, job_id: jobs.find((j) => j.customer_id === cust.krishnachura.id && j.hs_code === "04021000").id, customer_id: cust.krishnachura.id, received_at: at(-5), reference: "Challan CH-2026-21", lines: [{ sku: "MLK-SMP-25", description: "Skimmed milk powder 25 kg", expected: 1984, received: 1984, uom: "BAG", lot_no: inventory[7].lot_no, expiry: dateOnly(41), bin: "G-04-01-A", damage: "24 bags wet — moved to quarantine Q-01-01-A" }], status: "COMPLETED", received_by: U.warehouse_mgr.id },
  { id: uuid(), grn_no: "GRN-GEN-2026-0229", warehouse_id: wh["WH-CTG-GEN"].id, job_id: jobs.find((j) => j.customer_id === cust.shapla.id && j.hs_code === "21069099").id, customer_id: cust.shapla.id, received_at: at(-9), reference: "Challan CH-2026-17", lines: [{ sku: "NDL-SEAS-01", description: "Noodle seasoning premix", expected: 1840, received: 1840, uom: "DRUM", lot_no: inventory[5].lot_no, expiry: dateOnly(74), bin: "G-03-02-B", damage: null }], status: "COMPLETED", received_by: U.warehouse_mgr.id },
];
const udUp = [
  { id: uuid(), customer_id: cust.kadam.id, type: "UD", ref_no: "BKMEA/UD/2026/18842", issued_by: "BKMEA", material: "Polyester-cotton yarn", authorized_qty: 180000, utilized_qty: 119600, uom: "KG", valid_until: "2027-05-31", export_lc: "EXP LC 0912260004471" },
  { id: uuid(), customer_id: cust.nilkantha.id, type: "UD", ref_no: "BGMEA/UD/2026/40217", issued_by: "BGMEA", material: "Single jersey fabric", authorized_qty: 240000, utilized_qty: 188000, uom: "M", valid_until: "2027-03-31", export_lc: "EXP LC 0277260011820" },
  { id: uuid(), customer_id: cust.nilkantha.id, type: "UP", ref_no: "CBMS/UP/2026/007731", issued_by: "Customs Bond Commissionerate", material: "Accessories (buttons, labels)", authorized_qty: 1500000, utilized_qty: 860000, uom: "PCS", valid_until: "2027-03-31", export_lc: "EXP LC 0277260011820" },
];
const bondRegister = [];
let bal = { "YRN-PC": 21600, FAB: 98000, ACC: 0, FG: 0 };
[
  ["IN_BOND", "nilkantha", "ACC", "Buttons & labels received", 900000, "PCS", -48, "IM7 C-198220", udUp[2].ref_no],
  ["CONSUMPTION", "nilkantha", "FAB", "Single jersey fabric → T-shirts (coef. 1.42 m/pc, wastage 4%)", -46000, "M", -10, "Production order PO-7781", udUp[1].ref_no],
  ["CONSUMPTION", "nilkantha", "ACC", "Buttons consumed → T-shirts (8 pcs/pc)", -260000, "PCS", -10, "Production order PO-7781", udUp[2].ref_no],
  ["PRODUCTION", "nilkantha", "FG", "Finished T-shirts produced under bond", 32400, "PCS", -8, "Production order PO-7781", udUp[1].ref_no],
  ["EX_BOND", "nilkantha", "FG", "Finished T-shirts exported (EX1)", -32400, "PCS", -6, "EX1 C-411902", udUp[1].ref_no],
  ["IN_BOND", "kadam", "YRN-PC", "Polyester-cotton yarn", 38400, "KG", -3, "IM7 C-208851", udUp[0].ref_no],
].forEach(([entry_type, k, key, material, qty, uom, d, ref, ud]) => {
  bal[key] += qty;
  bondRegister.push({ id: uuid(), warehouse_id: wh["WH-CTG-SBW"].id, customer_id: cust[k].id, entry_type, ref_doc: ref, ud_up_ref: ud, material, qty, uom, date: at(d), balance_after: bal[key], recorded_by: U.warehouse_mgr.id });
});
const cycleCounts = [
  { id: uuid(), cc_no: "CC-2026-0041", warehouse_id: wh["WH-CTG-SBW"].id, scheduled_on: dateOnly(-1), blind: true, status: "WRITE_OFF_PENDING", lines: [{ lot_id: inventory[3].id, system_qty: 640000, counted_qty: 638800 }, { lot_id: inventory[4].id, system_qty: 8200, counted_qty: 8200 }], counted_by: U.warehouse_mgr.id, approvals: { warehouse_mgr: U.warehouse_mgr.id, compliance: null, management: null }, reason: "1,200 buttons below tolerance — suspected spillage at C-05" },
  { id: uuid(), cc_no: "CC-2026-0040", warehouse_id: wh["WH-CTG-GEN"].id, scheduled_on: dateOnly(-8), blind: true, status: "RECONCILED", lines: [{ lot_id: inventory[5].id, system_qty: 1840, counted_qty: 1840 }, { lot_id: inventory[6].id, system_qty: 620, counted_qty: 620 }], counted_by: U.warehouse_mgr.id, approvals: { warehouse_mgr: U.warehouse_mgr.id, compliance: U.doc_compliance.id, management: U.management.id }, reason: null },
  { id: uuid(), cc_no: "CC-2026-0042", warehouse_id: wh["WH-DHK-GEN"].id, scheduled_on: dateOnly(3), blind: true, status: "SCHEDULED", lines: [], counted_by: null, approvals: { warehouse_mgr: null, compliance: null, management: null }, reason: null },
];
const deliveryNotes = [
  { id: uuid(), dn_no: "DN-2026-0118", warehouse_id: wh["WH-CTG-SBW"].id, customer_id: cust.nilkantha.id, lines: [{ sku: "CTN-EXP-5PLY", qty: 1800, uom: "PCS" }], dispatched_at: at(-7), trip_id: null, docs: ["Bonded transfer note", "EX1 reference"], status: "DISPATCHED" },
  { id: uuid(), dn_no: "DN-2026-0119", warehouse_id: wh["WH-DHK-GEN"].id, customer_id: cust.doyel.id, lines: [{ sku: "NET-SW-24P", qty: 60, uom: "CTN" }], dispatched_at: null, trip_id: null, docs: ["Delivery challan"], status: "PICKING" },
];
const storageRates = [
  { warehouse_type: "GENERAL", basis: "PALLET_DAY", rate_bdt: 45 }, { warehouse_type: "GENERAL", basis: "CBM_DAY", rate_bdt: 30 },
  { warehouse_type: "SBW", basis: "PALLET_DAY", rate_bdt: 60 }, { warehouse_type: "ANY", basis: "HANDLING_IN_PER_TON", rate_bdt: 350 }, { warehouse_type: "ANY", basis: "HANDLING_OUT_PER_TON", rate_bdt: 350 },
];

/* ------------------------------------------------------------------ */
/* rate cards                                                           */
/* ------------------------------------------------------------------ */
const rateCards = [
  ["BOL", "OCEAN_FREIGHT", "CNSHA", "BDCGP", "20GP", "USD", 950, [["BAF", 120], ["THC", 85]], 14],
  ["BOL", "OCEAN_FREIGHT", "CNSHA", "BDCGP", "40HC", "USD", 1650, [["BAF", 220], ["THC", 130]], 14],
  ["ICX", "OCEAN_FREIGHT", "CNTSN", "BDCGP", "20GP", "USD", 1020, [["BAF", 125], ["CAF", 40]], 10],
  ["ICX", "OCEAN_FREIGHT", "AUMEL", "BDCGP", "40RF", "USD", 3700, [["BAF", 380], ["Reefer surcharge", 450]], 4],
  ["OSS", "OCEAN_FREIGHT", "SGSIN", "BDCGP", "LCL/CBM", "USD", 58, [["CFS", 18]], 7],
  ["OSS", "OCEAN_FREIGHT", "BDCGP", "DEHAM", "40HC", "USD", 2450, [["BAF", 310], ["B/L fee", 60]], 14],
  ["SBC", "AIR_FREIGHT", "INBOM", "BDDAC", "per kg (+100)", "USD", 2.1, [["FSC", 0.45], ["SSC", 0.12]], null],
  ["GFA", "AIR_FREIGHT", "BDDAC", "GBLHR", "per kg (+500)", "USD", 3.05, [["FSC", 0.6]], null],
  ["RTA", "TRUCKING", "Chattogram Port", "Dhaka (Gazipur)", "40' prime mover", "BDT", 32000, [["Night halt", 2500]], null],
  ["RTA", "TRUCKING", "Chattogram Port", "Sitakunda / Mirsharai", "40' prime mover", "BDT", 24500, [], null],
  ["SGC", "TRUCKING", "HSIA Cargo Village", "Dhaka city", "7.5 t covered van", "BDT", 9500, [], null],
  ["BHM", "TRUCKING", "Benapole", "Jashore / Khulna", "15 t truck", "BDT", 14500, [["Ferry", 1200]], null],
  ["SVD", "CFS", "Chattogram", "—", "per TEU", "BDT", 8200, [["Stuffing", 3500]], null],
  ["KCD", "CFS", "Chattogram", "—", "empty depot lift-on/off", "BDT", 2800, [], null],
].map(([v, type, o, d, unit, cur, rate, sur, free], i) => ({ id: uuid(), vendor_id: vend[v].id, type, origin: o, destination: d, unit, currency: cur, rate, surcharges: sur.map(([code, amount]) => ({ code, amount })), free_days: free, valid_from: i === 3 ? "2026-12-01" : "2026-10-01", valid_to: i === 3 ? "2026-12-31" : "2027-01-31" }));

/* ------------------------------------------------------------------ */
/* compliance vault, audit                                              */
/* ------------------------------------------------------------------ */
const licences = [
  ["TRADE_LICENCE", "Trade Licence — Dhaka HO", "TRAD/DSCC/045612/2026", "Dhaka South City Corporation", "DHK", "2027-06-30"],
  ["TRADE_LICENCE", "Trade Licence — Chattogram", "TRAD/CCC/118220/2026", "Chattogram City Corporation", "CTG", "2027-06-30"],
  ["CNF_LICENCE", "C&F Agent Licence — Custom House Chattogram", "CHC/CNF/0457", "Commissioner of Customs, Chattogram", "CTG", dateOnly(26)],
  ["CNF_LICENCE", "C&F Agent Licence — Custom House Dhaka", "CHD/CNF/1288", "Commissioner of Customs, Dhaka", "DHK", "2027-09-30"],
  ["CNF_LICENCE", "C&F Agent Licence — Custom House Benapole", "CHB/CNF/0311", "Commissioner of Customs, Benapole", "BNP", dateOnly(-4)],
  ["FF_REGISTRATION", "Freight Forwarder Licence (Ministry of Shipping)", "MOS/FF/2023/0219", "Department of Shipping", "DHK", "2027-12-31"],
  ["PORT_REGISTRATION", "CPA Berth/Terminal Operator Registration", "CPA/REG/7712", "Chittagong Port Authority", "CTG", dateOnly(58)],
  ["IRC_ERC", "IRC (company)", "BA-0458712", "CCI&E", "DHK", "2027-06-30"],
  ["BIN_TIN", "BIN certificate (central registration)", "000123456-0101", "NBR", "DHK", null],
  ["BOND_LICENCE", "Special Bonded Warehouse Licence", "CBMS/SBW/CTG/2024/0187", "Customs Bond Commissionerate, Chattogram", "CTG", "2027-08-31"],
  ["IATA", "IATA Cargo Agent accreditation", "IATA-42-3 0715", "IATA", "DHK", dateOnly(12)],
].map(([type, name, number, authority, b, expiry]) => ({ id: uuid(), type, name, number, authority, branch_id: br[b].id, issued_on: "2025-07-01", expiry_date: expiry, status: expiry && expiry < dateOnly(0) ? "EXPIRED" : expiry && expiry < dateOnly(30) ? "EXPIRING" : "VALID", document: true }));
const filings = [
  { id: uuid(), type: "MUSHAK_9_1", name: "Monthly VAT return (Mushak 9.1) — Nov 2026", period: "2026-11", due_date: "2026-12-15", filed_at: null, status: "DUE" },
  { id: uuid(), type: "MUSHAK_9_1", name: "Monthly VAT return (Mushak 9.1) — Oct 2026", period: "2026-10", due_date: "2026-11-15", filed_at: "2026-11-12T08:30:00.000Z", status: "FILED" },
  { id: uuid(), type: "OEMS_OVERDUE", name: "Bangladesh Bank OEMS — EXP overdue (4-month) report", period: "2026-Q4", due_date: "2026-12-10", filed_at: null, status: "DUE" },
  { id: uuid(), type: "INCOME_TAX", name: "Corporate income tax return FY2025-26 (Jul–Sep rebate window)", period: "FY2025-26", due_date: "2026-09-30", filed_at: "2026-09-22T05:00:00.000Z", status: "FILED", note: "Filed in Jul–Sep window: 5% early rebate (cap BDT 25,000)" },
  { id: uuid(), type: "BOND_AUDIT", name: "Bond licence renewal audit (2 of 3 years)", period: "2024-2027", due_date: "2027-06-30", filed_at: null, status: "UPCOMING" },
  { id: uuid(), type: "VDS_CERT", name: "VDS certificates (Mushak 6.6) to suppliers — Nov 2026", period: "2026-11", due_date: "2026-12-15", filed_at: null, status: "DUE" },
];

const auditEvents = [];
const ae = (days, actor, action, entity, ref, before, after, reason = null, delegator = null) => auditEvents.push({ id: uuid(), at: at(days), actor_id: actor, delegator_id: delegator, action, entity, entity_ref: ref, ip_address: `10.20.${int(1, 9)}.${int(10, 250)}`, correlation_id: `req_${sha(days + action + ref).slice(0, 16)}`, reason_code: reason, before, after });
jobs.slice(0, 14).forEach((j, i) => ae(-i * 1.7 - 0.2, U.operations.id, "JOB.TRANSITION", "jobs.shipment_jobs", j.job_no, { stage: "—" }, { stage: j.stage }));
dutyPayments.filter((d) => d.status === "PAID").forEach((d) => ae(-int(2, 20), U.finance_controller.id, "CUSTOMS.DUTY_PAYMENT.APPROVE", "customs.duty_payments", d.dp_no, { status: "REQUESTED" }, { status: "APPROVED" }, "MFA_STEP_UP_OK"));
invoices.filter((i) => i.status === "FINALIZED").forEach((inv) => ae(-int(3, 40), U.finance_controller.id, "FINANCE.INVOICE.FINALIZE", "finance.invoices", inv.inv_no, { status: "DRAFT", mushak_serial: null }, { status: "FINALIZED", mushak_serial: inv.mushak_serial }));
ae(-2.1, U.super_admin.id, "RBAC.ASSIGNMENT.UPDATE", "auth_rbac.user_role_assignments", "Kamal Uddin", { max_approval_amount_bdt: 1000000 }, { max_approval_amount_bdt: 2000000 }, "BRANCH_GROWTH");
ae(-6.4, U.super_admin.id, "CONFIG.TARIFF.UPDATE", "master.port_tariff_slabs", "BDCGP", { waiver: null }, { waiver: "CPA Board Decision No. 20350 (2026-12-01 → 2027-02-28)" }, "PORT_CIRCULAR");
ae(-0.9, U.branch_manager.id, "JOB.REASSIGN", "jobs.job_staff_assignments", jobs[5].job_no, { cnf: "Mizanur Rahman" }, { cnf: "Mizanur Rahman", ops: "Sabbir Ahmed" }, null, U.management.id);
auditEvents.sort((a, b) => b.at.localeCompare(a.at));

const securityEvents = [
  { id: uuid(), at: at(-0.05), user_id: U.cnf_agent.id, type: "AUTHZ_DENIED", detail: "403 SOD-03: attempted to approve own duty payment request", ip_address: "10.20.3.44" },
  { id: uuid(), at: at(-0.3), user_id: U.finance_controller.id, type: "MFA_CHALLENGE", detail: "TOTP step-up passed (RTGS approval > BDT 500,000)", ip_address: "10.20.1.12" },
  { id: uuid(), at: at(-1.1), user_id: null, type: "LOGIN_FAILED", detail: "3 failed attempts for tania.akter@… — throttled 60 s", ip_address: "103.88.14.201" },
  { id: uuid(), at: at(-2.1), user_id: U.super_admin.id, type: "ROLE_CHANGE", detail: "Approval ceiling raised for Branch Manager (CTG)", ip_address: "10.20.1.5" },
  { id: uuid(), at: at(-14), user_id: U.management.id, type: "BREAK_GLASS", detail: "Break-glass elevated 2h — INC-2026-0311 (bank file reconciliation). Reviewed & signed off by Internal Audit.", ip_address: "10.20.1.2" },
  { id: uuid(), at: at(-9), user_id: U.hr_payroll.id, type: "PDPA_PURGE", detail: "Biometric template purged for terminated employee EMP-0098", ip_address: "10.20.1.30" },
];
const delegations = [{ id: uuid(), delegator_id: U.management.id, delegate_id: U.branch_manager.id, scope: "Approve overruns ≤ BDT 2,000,000 (CTG)", valid_from: at(-3), valid_until: at(11), status: "ACTIVE", reason: "MD travelling (trade fair)" }];

/* 35 steps from the process reference */
const processSteps = [
  [1, 1, "Customer inquiry", "Receive cargo details: commodity, HS code, weight/CBM, origin, destination, Incoterms and mode.", "Sales / Customer Service", "Inquiry record", "M1"],
  [2, 1, "Costing and rate collection", "Collect rates from shipping lines, airlines, truck owners, CFS/terminals; add customs, port, handling and service charges plus margin.", "Pricing / Operations", "Cost sheet", "M1"],
  [3, 1, "Quotation, negotiation and agreement", "Send the quote, negotiate, confirm validity and payment terms, run credit/KYC checks, sign service agreement / work order.", "Sales / Accounts", "Approved quotation, work order", "M1"],
  [4, 2, "Job opening", "Generate a job number; record customer, shipment type, cargo details and assigned staff.", "Operations", "Job file", "M2"],
  [5, 2, "Document collection", "Collect the import or export document packet (LC, invoice, packing list, BL/AWB, CO, insurance, IRC/TIN/BIN or EXP, UD/UP).", "Documentation Team", "Complete document set", "M2"],
  [6, 2, "Verification and permits", "Cross-check LC, invoice, packing list and BL/AWB; obtain commodity clearances (BSTI, DoE, DGDA, plant quarantine).", "Documentation / Compliance", "Verified checklist, permits", "M2"],
  [7, 3, "Booking", "Book space with the shipping line or airline (export), or confirm the nominated carrier and terms (import).", "Freight Forwarding", "Booking confirmation", "M3"],
  [8, 3, "Origin handling (export)", "Cargo pickup, stuffing/consolidation, factory/ICD examination, sealing and movement to port or airport.", "Operations / Transport", "Stuffing report, seal number", "M3"],
  [9, 3, "Transit tracking", "Monitor vessel/flight schedules, transshipment and ETA; keep the customer updated.", "Operations / Customer Service", "Status updates", "M3"],
  [10, 3, "Pre-arrival preparation (import)", "Receive arrival notice, check IGM, prepare DO request and arrange advance funds.", "Clearing Team", "Arrival notice, IGM check", "M3"],
  [11, 4, "HS classification and duty estimate", "Confirm HS code and assessable value; calculate CD, RD, SD, VAT, AT and AIT in BDT.", "C&F / Clearing Team", "Duty estimate", "M4"],
  [12, 4, "Bill of Entry / Bill of Export", "File the declaration through ASYCUDA World with supporting documents.", "C&F Agent", "Bill of Entry / Export", "M4"],
  [13, 4, "Assessment and examination", "Document check, valuation review, physical examination or scanning, resolution of customs queries.", "C&F / Customs", "Assessment notice", "M4"],
  [14, 4, "Duty and tax payment", "Pay assessed duty via bank/online channel; record as reimbursable job advance.", "C&F / Accounts", "Payment receipt", "M4"],
  [15, 4, "Release order and DO", "Obtain customs release (OOC); carrier issues Delivery Order after charges are paid.", "C&F Agent", "Release order, DO", "M4"],
  [16, 4, "Port and terminal formalities", "Pay port/terminal charges, arrange equipment and gate pass; track free time.", "C&F / Port Liaison", "Gate pass, port bills", "M4"],
  [17, 5, "Trip planning", "Choose vehicle, driver and route; decide FTL, PTL or multi-drop.", "Transport Team", "Trip sheet", "M5"],
  [18, 5, "Dispatch documents", "Issue challan, gate pass and loading records; confirm seals and quantities.", "Transport / Warehouse", "Challan, gate pass", "M5"],
  [19, 5, "Trip expense control", "Record fuel, toll, ferry, loading/unloading costs; issue and settle driver advance.", "Transport / Accounts", "Trip expense ledger", "M5"],
  [20, 5, "In-transit monitoring", "Track by driver calls or GPS; raise alerts for delay, deviation or incidents.", "Transport / Operations", "Status log", "M5"],
  [21, 5, "Delivery and proof of delivery", "Unload; obtain signed challan/receipt; record shortage or damage.", "Transport / Driver", "POD", "M5"],
  [22, 5, "Empty container return", "Return empty container to depot within free time; recover deposits.", "Operations", "Return receipt", "M5"],
  [23, 6, "Receiving and put-away", "Inspect and count inbound goods, record variances, place stock in locations.", "Warehouse Team", "Goods receipt note", "M6"],
  [24, 6, "Inventory control", "Bonded/general stock records, location control, cycle counts, expiry and damage tracking.", "Warehouse Team", "Stock report", "M6"],
  [25, 6, "Picking, packing and dispatch", "Pick, pack, label and dispatch with documents incl. bonded / re-export papers.", "Warehouse / Transport", "Delivery note", "M6"],
  [26, 7, "Job costing", "Compare estimated and actual cost across freight, port, customs, transport, labour, misc.", "Accounts / Operations", "Job cost sheet", "M7"],
  [27, 7, "Invoicing", "Separate reimbursables from service charges; apply VAT as applicable.", "Accounts", "Invoice, bill statement", "M7"],
  [28, 7, "Collection and follow-up", "Track receivables ageing, collect payment, settle advances and pay orders.", "Accounts / Sales", "Money receipt", "M7"],
  [29, 7, "Vendor payments", "Pay truck owners, shipping agents, CFS/terminals and labour against verified bills.", "Accounts", "Payment vouchers", "M7"],
  [30, 7, "Job closing and claims", "Confirm profit, archive documents, handle claims.", "Operations / Accounts", "Closed job file", "M7"],
  [31, 8, "MIS and reporting", "Job status, profitability, receivables, trip and fleet performance.", "Management", "MIS reports", "M8"],
  [32, 8, "Fleet management", "Maintenance schedule, licence and fitness renewals, fuel monitoring.", "Transport Manager", "Fleet register", "M8"],
  [33, 8, "HR and payroll", "Staff, drivers and labour records, attendance, trip allowances, incentives and payroll.", "HR / Accounts", "Payroll, driver records", "M8"],
  [34, 8, "Compliance", "Trade licence, C&F licence, TIN/VAT returns, port and carrier registrations.", "Compliance / Accounts", "Licence and return files", "M8"],
  [35, 8, "Customer feedback", "Collect feedback, review service failures, maintain relationships.", "Sales / Customer Service", "Feedback log", "M8"],
].map(([step, phase, name, activities, owner, output, module]) => ({ step, phase, name, activities, owner, output, module }));
const phases = [
  { phase: 1, name: "Business Acquisition & Quotation", steps: [1, 3], module: "M1" },
  { phase: 2, name: "Job Creation & Documentation", steps: [4, 6], module: "M2" },
  { phase: 3, name: "Freight & Shipment Handling", steps: [7, 10], module: "M3" },
  { phase: 4, name: "Customs Clearing & Port Operations", steps: [11, 16], module: "M4" },
  { phase: 5, name: "Transport & Delivery", steps: [17, 22], module: "M5" },
  { phase: 6, name: "Warehousing (conditional)", steps: [23, 25], module: "M6" },
  { phase: 7, name: "Billing, Accounts & Job Closing", steps: [26, 30], module: "M7" },
  { phase: 8, name: "Management & Support", steps: [31, 35], module: "M8" },
];

/* golden tests as data so the UI can display them */
const goldenTests = [
  { id: "TC1", name: "Commercial importer — consumer good", input: { fob: 10000, freight: 600, insurance: 100, fx: 122, rates: { cd: 25, rd: 5, sd: 20, vat: 15, at: 7.5, ait: 5 } }, expected: { av_bdt: 1318454.0, cd: 329613.5, rd: 65922.7, sd: 342798.04, vat: 308518.24, at: 154259.12, ait: 65922.7, total: 1267034.3, tti_pct: 96.1 } },
  { id: "TC2", name: "Industrial manufacturer — raw material", input: { fob: 10000, freight: 600, insurance: 100, fx: 122, rates: { cd: 5, rd: 0, sd: 0, vat: 15, at: 2, ait: 5 } }, expected: { av_bdt: 1318454.0, cd: 65922.7, rd: 0, sd: 0, vat: 207656.51, at: 27687.53, ait: 65922.7, total: 367189.44, tti_pct: 27.85 } },
];
for (const g of goldenTests) {
  const got = duty({ ...g.input, insurance: g.input.insurance });
  for (const [k, v] of Object.entries(g.expected)) if (Math.abs(got[k] - v) > 0.001) throw new Error(`Golden ${g.id} ${k}: expected ${v} got ${got[k]}`);
}

/* ------------------------------------------------------------------ */
/* write                                                                */
/* ------------------------------------------------------------------ */
console.log("Writing demo data:");
write("meta", { generated_for: "SRS-LOG-ERP-BD-2026-001", now: new Date(NOW).toISOString(), timezone: "Asia/Dhaka", disclaimer: "All records are fictional demo data. Tariff rates, slabs and codes are illustrative, not statutory values." });
write("branches", branches);
write("ports", ports);
write("locations", locations);
write("permit_agencies", permitAgencies);
write("hs_tariffs", hsTariffs);
write("at_rates", atRates);
write("fx_rates", fxRates);
write("vat_service_codes", vatServiceCodes);
write("port_tariffs", portTariffs);
write("line_detention", ["BOL", "ICX", "OSS"].map((c, i) => ({
  carrier_id: vend[c].id, carrier: vend[c].name, dry_free_days: 4, reefer_free_days: 2, basis: "calendar days from discharge until empty return (EIR)",
  slabs: [ { from_day: 1, to_day: 5, usd_20: 15 + i * 2, usd_40: 30 + i * 4 }, { from_day: 6, to_day: 10, usd_20: 30 + i * 2, usd_40: 60 + i * 4 }, { from_day: 11, to_day: null, usd_20: 50, usd_40: 100 } ],
  reefer_multiplier: 2.5, valid_from: "2026-07-01", valid_to: "2027-06-30",
})));
write("parties", parties);
write("roles", roles);
write("users", users);
write("sod_rules", sodRules);
write("delegations", delegations);
write("process_steps", { phases, steps: processSteps });
write("golden_tests", goldenTests);
write("rate_cards", rateCards);
write("inquiries", inquiries);
write("cost_sheets", costSheets);
write("quotations", quotations);
write("jobs", jobs);
write("job_documents", documents);
write("document_verifications", verifications);
write("bsw_permits", permits);
write("bookings", bookings);
write("containers", containers);
write("tracking_events", events.sort((a, b) => a.event_time.localeCompare(b.event_time)));
write("arrival_notices", arrivals);
write("declarations", declarations);
write("duty_payments", dutyPayments);
write("gate_passes", gatePasses);
write("vehicles", vehicles);
write("maintenance_logs", maintenanceLogs);
write("fuel_logs", fuelLogs);
write("employees", employees);
write("payroll_runs", payrollRuns);
write("trips", trips);
write("trip_expenses", expenses);
write("pods", pods);
write("empty_returns", emptyReturns);
write("warehouses", warehouses);
write("inventory_lots", inventory);
write("grns", grns);
write("ud_up", udUp);
write("bond_register", bondRegister);
write("cycle_counts", cycleCounts);
write("delivery_notes", deliveryNotes);
write("storage_rates", storageRates);
write("job_costs", jobCosts);
write("invoices", invoices);
write("credit_notes", creditNotes);
write("money_receipts", receipts);
write("vendor_bills", vendorBills);
{
  /* Additional FR-FIN-010 scenarios: a port-demurrage dispute, a line detention-deposit refund nearing
   * its limitation date, and a settled marine insurance claim. */
  const byNo = (n) => jobs.find((j) => j.job_no.endsWith(n));
  const extra = [
    ["00417", "DEMURRAGE_DISPUTE", "MANUAL", 186000, 0, "Chittagong Port Authority (Traffic Dept.)", "NEGOTIATION", -24, dateOnly(-24 + 365 * 3), "Port rent billed for 4 days while the B/E was held for RED-lane examination at Customs' instance. Waiver application filed with the Traffic Manager citing the examination memo. 2026-11-20: CPA asked for the examination order copy; sent.", 5],
    ["00412", "DETENTION_REFUND", "MANUAL", 64800, 0, "Orient Star Shipping", "SUBMITTED", -40, dateOnly(55), "Line withheld the container deposit citing damage; EIR at Karnafuli depot shows a clean return. Limitation counts from the original deposit on the line's standing account.", 4],
    ["00418", "MARINE_INSURANCE", "MANUAL", 238000, 214200, "Pragati Insurance Ltd", "SETTLED", -70, dateOnly(-70 + 365 * 3), "Wet damage to 12 cartons in transit. Joint survey on 2026-09-28; insurer settled at 90 % under the open cover, less excess.", 7],
  ];
  for (const [no, type, source, claimed, recovered, cp, status, opened, lim, note, corr] of extra) {
    const j = byNo(no);
    if (!j) continue;
    clmSeq++;
    claims.push({ id: uuid(), claim_no: `CLM-2026-${pad(clmSeq, 3)}`, job_id: j.id, type, source, claimed_bdt: claimed, recovered_bdt: recovered, counterparty: cp, status, opened_at: at(opened), limitation_date: lim, survey_report: note, correspondence: corr });
  }
}
write("claims", claims);
write("feedback", feedback);
write("company_licences", licences);
write("compliance_filings", filings);
write("audit_events", auditEvents);
write("security_events", securityEvents);
console.log("Golden duty tests TC1/TC2: PASS");
