import type { Metadata } from "next"
import { ArrivalsView } from "./arrivals-view"

export const metadata: Metadata = { title: "Arrivals & pre-arrival funds" }

export default function ArrivalsPage() {
  return <ArrivalsView />
}
