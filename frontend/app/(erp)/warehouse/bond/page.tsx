import type { Metadata } from "next"
import { BondView } from "./bond-view"

export const metadata: Metadata = { title: "Bond register & UD/UP" }

export default function BondPage() {
  return <BondView />
}
