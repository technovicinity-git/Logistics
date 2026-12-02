import type { Metadata } from "next"
import { FeedbackView } from "./feedback-view"

export const metadata: Metadata = { title: "Customer feedback" }

export default function FeedbackPage() {
  return <FeedbackView />
}
