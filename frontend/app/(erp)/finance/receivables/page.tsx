import type { Metadata } from "next"
import { ReceivablesView } from "./receivables-view"

export const metadata: Metadata = { title: "Receivables & receipts" }

export default function ReceivablesPage() {
  return <ReceivablesView />
}
