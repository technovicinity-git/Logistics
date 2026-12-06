import type { Metadata } from "next"
import { DepartmentsView } from "./view"

export const metadata: Metadata = { title: "Departments & designations" }

export default function Page() {
  return <DepartmentsView />
}
