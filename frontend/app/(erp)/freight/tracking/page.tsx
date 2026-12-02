import type { Metadata } from "next"
import { TrackingView } from "./tracking-view"

export const metadata: Metadata = { title: "Shipment tracking" }

export default function TrackingPage() {
  return <TrackingView />
}
