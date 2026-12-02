import type { Metadata } from "next"
import { ApprovalsView } from "./approvals-view"

export const metadata: Metadata = { title: "Approvals inbox" }

export default function ApprovalsPage() {
  return <ApprovalsView />
}
