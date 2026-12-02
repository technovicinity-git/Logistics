import type { Metadata } from "next"
import { InvoiceDetail } from "./invoice-detail"

export const metadata: Metadata = { title: "Invoice" }

export default function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  return <InvoiceDetail params={params} />
}
