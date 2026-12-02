import type { Metadata } from "next"
import { FleetView } from "./fleet-view"

export const metadata: Metadata = { title: "Fleet register" }

export default function FleetPage() {
  return <FleetView />
}
