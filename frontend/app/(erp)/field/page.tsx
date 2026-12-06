import type { Metadata } from "next"
import { Guard } from "@/components/erp/session"
import { FieldHome } from "./field-home"

export const metadata: Metadata = { title: "My trips" }

export default function FieldPage() {
  return <Guard cap={"field.pod"}><FieldHome /></Guard>
}
