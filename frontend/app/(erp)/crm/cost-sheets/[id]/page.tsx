import type { Metadata } from "next"
import { CostSheetDetail } from "./cost-sheet-detail"

export const metadata: Metadata = { title: "Cost sheet" }

export default function CostSheetPage({ params }: { params: Promise<{ id: string }> }) {
  return <CostSheetDetail params={params} />
}
