import type { Metadata } from "next"
import { MisView } from "./mis-view"

export const metadata: Metadata = { title: "MIS & KPIs" }

export default function MisPage() {
  return <MisView />
}
