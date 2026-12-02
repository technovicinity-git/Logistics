import type { Metadata } from "next"
import { InvoicesView } from "./invoices-view"

export const metadata: Metadata = { title: "Invoices (Mushak 6.3)" }

export default function InvoicesPage() {
  return <InvoicesView />
}
