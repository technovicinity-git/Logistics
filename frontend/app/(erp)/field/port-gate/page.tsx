import type { Metadata } from "next"
import { Guard } from "@/components/erp/session"
import { PortGate } from "./port-gate"

export const metadata: Metadata = { title: "Port gate" }

export default function PortGatePage() {
  return <Guard cap={["field.port_gate", "customs.gate_pass.manage"]}><PortGate /></Guard>
}
