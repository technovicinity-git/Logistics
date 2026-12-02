import type { Metadata } from "next"
import { ClaimsView } from "./claims-view"

export const metadata: Metadata = { title: "Claims & disputes" }

export default function ClaimsPage() {
  return <ClaimsView />
}
