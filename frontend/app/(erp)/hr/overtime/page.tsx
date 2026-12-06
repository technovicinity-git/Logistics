import type { Metadata } from "next"
import { OvertimeView } from "./view"

export const metadata: Metadata = { title: "Overtime" }

export default function Page() {
  return <OvertimeView />
}
