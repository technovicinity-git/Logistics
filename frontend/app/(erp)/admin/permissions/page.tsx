import type { Metadata } from "next"
import { PermissionsView } from "./permissions-view"

export const metadata: Metadata = { title: "Permissions" }

export default function Page() {
  return <PermissionsView />
}
