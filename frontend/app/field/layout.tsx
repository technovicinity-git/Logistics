import type { Metadata } from "next"
import { SessionProvider } from "@/components/erp/session"
import { StepUpProvider } from "@/components/erp/actions"
import { FieldShell } from "./field-shell"

export const metadata: Metadata = { title: { default: "Field", template: "%s · ERP Field" } }

export default function FieldLayout({ children }: LayoutProps<"/field">) {
  return (
    <SessionProvider>
      <StepUpProvider>
        <FieldShell>{children}</FieldShell>
      </StepUpProvider>
    </SessionProvider>
  )
}
