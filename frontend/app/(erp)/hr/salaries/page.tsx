import type { Metadata } from "next"
import { SalariesView } from "./view"

export const metadata: Metadata = { title: "Salaries" }

export default function Page() {
  return <SalariesView />
}
