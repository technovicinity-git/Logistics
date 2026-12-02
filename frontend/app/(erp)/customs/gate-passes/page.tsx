import type { Metadata } from "next"
import { GatePassesView } from "./gate-passes-view"

export const metadata: Metadata = { title: "Release, DO & gate pass" }

export default function GatePassesPage() {
  return <GatePassesView />
}
