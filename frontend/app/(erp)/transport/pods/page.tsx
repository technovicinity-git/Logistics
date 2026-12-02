import type { Metadata } from "next"
import { PodsView } from "./pods-view"

export const metadata: Metadata = { title: "Proof of delivery" }

export default function PodsPage() {
  return <PodsView />
}
