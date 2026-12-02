import type { Metadata } from "next"
import { HrView } from "./hr-view"

export const metadata: Metadata = { title: "HR & payroll" }

export default function HrPage() {
  return <HrView />
}
