import type { Metadata } from "next"
import { Suspense } from "react"
import { PodForm } from "./pod-form"

export const metadata: Metadata = { title: "e-POD" }

export default function PodPage() {
  return (
    <Suspense>
      <PodForm />
    </Suspense>
  )
}
