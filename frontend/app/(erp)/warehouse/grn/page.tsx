import type { Metadata } from "next"
import { GrnView } from "./grn-view"

export const metadata: Metadata = { title: "Goods receipts" }

export default function GrnPage() {
  return <GrnView />
}
