import type { Metadata } from "next"
import { TripsView } from "./trips-view"

export const metadata: Metadata = { title: "Dispatch board" }

export default function TripsPage() {
  return <TripsView />
}
