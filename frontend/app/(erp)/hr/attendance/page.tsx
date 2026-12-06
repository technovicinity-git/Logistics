import type { Metadata } from "next"
import { AttendanceView } from "./view"

export const metadata: Metadata = { title: "Attendance & holidays" }

export default function Page() {
  return <AttendanceView />
}
