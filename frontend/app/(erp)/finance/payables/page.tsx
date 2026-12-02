import type { Metadata } from "next"
import { PayablesView } from "./payables-view"

export const metadata: Metadata = { title: "Payables & vouchers" }

export default function PayablesPage() {
  return <PayablesView />
}
