import type { Metadata } from "next"
import { PermitsView } from "./permits-view"

export const metadata: Metadata = { title: "BSW permits" }

export default function PermitsPage() {
  return <PermitsView />
}
