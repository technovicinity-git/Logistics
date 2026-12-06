import type { Metadata } from "next"
import { ExpensesView } from "./view"

export const metadata: Metadata = { title: "Expense claims" }

export default function Page() {
  return <ExpensesView />
}
