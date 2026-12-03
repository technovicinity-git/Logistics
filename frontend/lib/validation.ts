/* Shared Zod building blocks for every form (React Hook Form + zodResolver).
 * Messages are written for the person filling the form. The domain actions in
 * lib/ still re-check business rules (state, permissions, duplicates). */
import { z } from "zod"
import { DEMO_NOW } from "./clock"

/** Required text, trimmed. */
export const text = (label: string, min = 1, max = 200) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .min(min, `${label} needs at least ${min} characters`)
    .max(max, `${label} can be at most ${max} characters`)

/** Optional text, trimmed ("" allowed). */
export const optText = (label = "This field", max = 200) => z.string().trim().max(max, `${label} can be at most ${max} characters`)

/** An empty string, or a value that matches the given schema. */
export const orEmpty = <S extends z.ZodType<string, string>>(s: S) => z.union([z.literal(""), s])

/** A number from <input type="number"> registered with valueAsNumber (empty → NaN). */
export const num = (label: string) =>
  z.number({ error: (iss) => (iss.input === undefined || Number.isNaN(iss.input) ? `${label} is required` : `${label} must be a number`) })

export const money = (label: string) => num(label).min(0, `${label} can’t be negative`).max(1e12, `${label} is too large`)
export const positive = (label: string) => num(label).gt(0, `${label} must be more than 0`).max(1e12, `${label} is too large`)
export const count = (label: string, min = 1, max = 1_000_000) =>
  num(label).int(`${label} must be a whole number`).min(min, min === 0 ? `${label} can’t be negative` : `${label} must be at least ${min}`).max(max, `${label} can be at most ${max.toLocaleString("en-IN")}`)

/** A choice from a select: "" means nothing picked. */
export const pick = (label: string) => z.string().min(1, `Choose ${label.toLowerCase()}`)

export const isoDate = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `Pick ${label.toLowerCase()}`)
export const isoDateTime = (label: string) => z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, `Pick ${label.toLowerCase()}`)

/* ---------------- Bangladesh identifiers ---------------- */

export const BD_MOBILE_RE = /^(?:\+?880|0)1[3-9]\d{8}$/
export const bdPhone = z.string().trim().min(1, "Phone is required").regex(BD_MOBILE_RE, "Use a Bangladesh mobile number, e.g. 01711000111 or +8801711000111")
export const email = z.string().trim().email("Enter a valid email address")
export const optEmail = orEmpty(email)

/** VAT Business Identification Number: 9 digits, dash, 4 digits. */
export const bin = z.string().trim().regex(/^\d{9}-\d{4}$/, "BIN looks like 000123456-0101 (9 digits, dash, 4 digits)")
/** e-TIN: 12 digits. */
export const tin = z.string().trim().regex(/^\d{12}$/, "TIN is 12 digits")
/** 8-digit Bangladesh HS code. */
export const hsCode = z.string().trim().regex(/^\d{8}$/, "HS code is 8 digits")
/** Container number: 4 letters + 7 digits (ISO 6346). */
export const containerNo = z.string().trim().toUpperCase().regex(/^[A-Z]{4}\d{7}$/, "Container number looks like MSKU1234567")

/** Free-text reason for an audited action. */
export const reason = (min = 10) => text("Reason", min, 500)

/** One-time authenticator code. */
export const otp = z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code")

export { z }

/* ---------------- dates against the demo clock ---------------- */

/** Today in the demo calendar (YYYY-MM-DD). */
export const demoToday = () => DEMO_NOW.toISOString().slice(0, 10)
/** A date strictly after today (renewals, expiries). */
export const futureDate = (label: string) => isoDate(label).refine((d) => d > demoToday(), `${label} must be after today`)
/** A date on or before today (events that already happened). */
export const pastDate = (label: string) => isoDate(label).refine((d) => d <= demoToday(), `${label} can’t be in the future`)

/* ---------------- sign-in (shared by the login form and the login Server Action) ---------------- */

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Enter your work email").email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password").max(200, "Password is too long"),
  otp: orEmpty(otp),
})
