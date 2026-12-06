import type { Metadata } from "next"
import { Guard } from "@/components/erp/session"
import { Suspense } from "react"
import { PodForm } from "./pod-form"

export const metadata: Metadata = { title: "e-POD" }

export default function PodPage() {
  return (
    <Suspense>
      <Guard cap={"field.pod"}><PodForm /></Guard>
    </Suspense>
  )
}
