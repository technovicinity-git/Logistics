import type { Metadata } from "next"
import { PeopleView } from "@/components/erp/people-view"

export const metadata: Metadata = { title: "Drivers" }

export default function DriversPage() {
  return <PeopleView kind="drivers" />
}
