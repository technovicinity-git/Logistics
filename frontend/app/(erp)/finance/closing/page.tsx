import type { Metadata } from "next"
import { ClosingView } from "./closing-view"

export const metadata: Metadata = { title: "Job closing gate" }

export default function ClosingPage() {
  return <ClosingView />
}
