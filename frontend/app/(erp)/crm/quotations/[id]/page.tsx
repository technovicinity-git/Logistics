import type { Metadata } from "next"
import { QuotationDetail } from "./quotation-detail"

export const metadata: Metadata = { title: "Quotation" }

export default function QuotationPage({ params }: { params: Promise<{ id: string }> }) {
  return <QuotationDetail params={params} />
}
