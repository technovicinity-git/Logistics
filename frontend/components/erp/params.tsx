"use client"

import { Suspense, use, type ReactNode } from "react"
import { Skeleton } from "@/components/ui/skeleton"

/** Unwraps a dynamic route's params promise for a client view (Next 16: params are async). */
export function WithParams<P>({ params, children }: { params: Promise<P>; children: (p: P) => ReactNode }) {
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" />}>
      <Unwrap params={params}>{children}</Unwrap>
    </Suspense>
  )
}
function Unwrap<P>({ params, children }: { params: Promise<P>; children: (p: P) => ReactNode }) {
  return <>{children(use(params))}</>
}
