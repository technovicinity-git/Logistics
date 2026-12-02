import type { Metadata } from "next"
import { DutyCalculatorView } from "./duty-calculator-view"

export const metadata: Metadata = { title: "Duty calculator" }

export default function DutyCalculatorPage() {
  return <DutyCalculatorView />
}
