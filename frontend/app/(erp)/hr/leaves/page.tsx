import type { Metadata } from "next"
import { LeavesView } from "./view"

export const metadata: Metadata = { title: "Leaves" }

export default function Page() {
  return <LeavesView />
}
