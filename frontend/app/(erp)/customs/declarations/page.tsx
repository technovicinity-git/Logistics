import type { Metadata } from "next"
import { DeclarationsView } from "./declarations-view"

export const metadata: Metadata = { title: "Goods declarations" }

export default function DeclarationsPage() {
  return <DeclarationsView />
}
