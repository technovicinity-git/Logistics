import type { Metadata } from "next"
import { CostSheetsView } from "./cost-sheets-view"

export const metadata: Metadata = { title: "Cost sheets" }

export default function CostSheetsPage() {
  return <CostSheetsView />
}
