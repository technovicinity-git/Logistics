import type { Metadata } from "next"
import { PortGate } from "./port-gate"

export const metadata: Metadata = { title: "Port gate" }

export default function PortGatePage() {
  return <PortGate />
}
