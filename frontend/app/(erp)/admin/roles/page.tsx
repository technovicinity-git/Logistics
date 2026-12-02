import type { Metadata } from "next"
import { RolesView } from "./roles-view"

export const metadata: Metadata = { title: "Roles & SoD matrix" }

export default function Page() {
  return <RolesView />
}
