import type { Metadata } from "next"
import { DemurrageView } from "./demurrage-view"

export const metadata: Metadata = { title: "Demurrage & detention" }

export default function DemurragePage() {
  return <DemurrageView />
}
