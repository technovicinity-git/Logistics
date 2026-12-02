import type { Metadata } from "next"
import { ConfigView } from "./config-view"

export const metadata: Metadata = { title: "Tariffs & config" }

export default function Page() {
  return <ConfigView />
}
