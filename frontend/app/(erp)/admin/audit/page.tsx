import type { Metadata } from "next"
import { AuditView } from "./audit-view"

export const metadata: Metadata = { title: "Audit & security log" }

export default function Page() {
  return <AuditView />
}
