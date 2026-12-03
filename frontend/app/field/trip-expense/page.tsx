import type { Metadata } from "next"
import { Suspense } from "react"
import { ExpenseForm } from "./expense-form"

export const metadata: Metadata = { title: "Trip expense" }

export default function ExpensePage() {
  return (
    <Suspense>
      <ExpenseForm />
    </Suspense>
  )
}
