import type { Metadata } from "next"
import { SessionProvider } from "@/components/erp/session"
import { StepUpProvider } from "@/components/erp/actions"
import { PortalShell } from "./portal-shell"

export const metadata: Metadata = { title: { default: "Portal", template: "%s · Partner Portal" } }

export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <SessionProvider>
      <StepUpProvider>
        <PortalShell>{children}</PortalShell>
      </StepUpProvider>
    </SessionProvider>
  )
}
