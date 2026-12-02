import type { Metadata } from "next"
import { DocumentsQueueView } from "./documents-view"

export const metadata: Metadata = { title: "Document verification" }

export default function DocumentsPage() {
  return <DocumentsQueueView />
}
