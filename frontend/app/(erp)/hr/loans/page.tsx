import type { Metadata } from "next"
import { LoansView } from "./view"

export const metadata: Metadata = { title: "Loans & advances" }

export default function Page() {
  return <LoansView />
}
