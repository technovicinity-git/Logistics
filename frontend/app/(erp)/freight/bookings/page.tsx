import type { Metadata } from "next"
import { BookingsView } from "./bookings-view"

export const metadata: Metadata = { title: "Bookings & B/L" }

export default function BookingsPage() {
  return <BookingsView />
}
