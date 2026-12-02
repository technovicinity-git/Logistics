import { SessionProvider } from "@/components/erp/session"
import { StepUpProvider } from "@/components/erp/actions"
import { AppShell } from "@/components/erp/app-shell"

export default function ErpLayout({ children }: LayoutProps<"/">) {
  return (
    <SessionProvider>
      <StepUpProvider>
        <AppShell>{children}</AppShell>
      </StepUpProvider>
    </SessionProvider>
  )
}
