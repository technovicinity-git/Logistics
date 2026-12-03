import type { Metadata } from "next"
import { PortalHome } from "./portal-home"

export const metadata: Metadata = { title: "Home" }

export default function PortalPage() {
  return <PortalHome />
}
