import type { Metadata } from "next"
import { ProcessView } from "./process-view"

export const metadata: Metadata = { title: "Process map" }

export default function ProcessPage() {
  return <ProcessView />
}
