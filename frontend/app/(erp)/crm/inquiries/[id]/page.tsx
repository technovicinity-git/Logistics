import type { Metadata } from "next"
import { InquiryDetail } from "./inquiry-detail"

export const metadata: Metadata = { title: "Inquiry" }

export default function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  return <InquiryDetail params={params} />
}
