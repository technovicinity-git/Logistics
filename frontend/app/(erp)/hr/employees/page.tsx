import type { Metadata } from "next"
import { PeopleView } from "@/components/erp/people-view"

export const metadata: Metadata = { title: "Employees" }

export default function EmployeesPage() {
  return <PeopleView kind="employees" />
}
