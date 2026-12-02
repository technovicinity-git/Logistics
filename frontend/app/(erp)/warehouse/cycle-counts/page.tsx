import type { Metadata } from "next"
import { CycleCountsView } from "./cycle-counts-view"

export const metadata: Metadata = { title: "Cycle counts" }

export default function CycleCountsPage() {
  return <CycleCountsView />
}
