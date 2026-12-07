import type { Metadata } from "next"
import { LoginForm } from "./login-form"
import { ThemeToggle } from "@/components/erp/theme-toggle"
import { Logo } from "@/components/erp/logo"

export const metadata: Metadata = { title: "Sign in" }

export default function LoginPage() {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1fr_1.1fr]">
      <div className="hidden flex-col justify-between bg-[oklch(0.21_0.03_255)] p-10 text-white lg:flex">
        <Logo tone="inverse" markClassName="size-12" />
        <div className="space-y-4">
          <h1 className="text-3xl leading-tight font-semibold">One auditable job file from inquiry to closing.</h1>
          <p className="max-w-md text-sm text-white/70">
            Freight forwarding, C&F customs clearing, inland transport and bonded warehousing across sea, air, land and multimodal moves — 8 phases, 35
            controlled steps.
          </p>
          <ul className="grid max-w-md grid-cols-2 gap-2 text-xs text-white/80">
            {["Six-layer duty engine", "Dual-clock demurrage", "Mushak 6.3 split invoicing", "Maker-checker SoD", "Offline e-POD", "CBMS bond register"].map((t) => (
              <li key={t} className="rounded-md bg-white/10 px-2 py-1.5">{t}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-white/50">Demo environment · all data fictional · clock pinned to 02 Dec 2026, Asia/Dhaka</p>
      </div>
      <div className="relative flex items-center justify-center p-6">
        <ThemeToggle className="absolute top-4 right-4" />
        <LoginForm />
      </div>
    </div>
  )
}
