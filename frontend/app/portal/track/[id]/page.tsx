import type { Metadata } from "next"
import { PortalTrack } from "./portal-track"

export const metadata: Metadata = { title: "Shipment" }

export default function TrackPage({ params }: { params: Promise<{ id: string }> }) {
  return <PortalTrack params={params} />
}
