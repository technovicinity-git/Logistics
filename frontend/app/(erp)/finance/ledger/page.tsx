import type { Metadata } from "next"
import { LedgerView } from "./ledger-view"

export const metadata: Metadata = { title: "General ledger" }

export default function LedgerPage() {
  return <LedgerView />
}
