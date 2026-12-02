import type { Metadata } from "next"
import { EmptyReturnsView } from "./empty-returns-view"

export const metadata: Metadata = { title: "Empty returns & deposits" }

export default function EmptyReturnsPage() {
  return <EmptyReturnsView />
}
