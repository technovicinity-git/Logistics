import type { Metadata } from "next"
import { FieldHome } from "./field-home"

export const metadata: Metadata = { title: "My trips" }

export default function FieldPage() {
  return <FieldHome />
}
