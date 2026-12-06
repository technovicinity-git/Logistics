import type { Metadata } from "next"
import { Guard } from "@/components/erp/session"
import { Suspense } from "react"
import { ExpenseForm } from "./expense-form"

export const metadata: Metadata = { title: "Trip expense" }

export default function ExpensePage() {
  return (
    <Suspense>
      <Guard cap={"field.trip_expense"}><ExpenseForm /></Guard>
    </Suspense>
  )
}
