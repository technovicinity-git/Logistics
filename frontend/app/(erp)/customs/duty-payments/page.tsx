import type { Metadata } from "next"
import { DutyPaymentsView } from "./duty-payments-view"

export const metadata: Metadata = { title: "Duty payments" }

export default function DutyPaymentsPage() {
  return <DutyPaymentsView />
}
