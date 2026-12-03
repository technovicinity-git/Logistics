import type { Metadata, Viewport } from "next"
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { StoreHydrator } from "@/components/erp/store-hydrator"
import { THEME_SCRIPT } from "@/lib/theme"
import "./globals.css"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })
// UTF-8 Bangla for Mushak 6.3 invoices, challans and port descriptions (SRS §6.2)
const bengali = Noto_Sans_Bengali({ variable: "--font-noto-bengali", subsets: ["bengali"], weight: ["400", "500", "600"] })

export const metadata: Metadata = {
  title: { default: "Logistics ERP", template: "%s · Logistics ERP" },
  description: "Multimodal logistics and C&F management — freight, customs, transport, warehousing and billing.",
  manifest: "/manifest.webmanifest",
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1d3f7a" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1a2e" },
  ],
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} ${bengali.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        {/* Applies the saved light/dark theme before first paint (no flash). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <TooltipProvider>
          <Toaster>
            <StoreHydrator />
            {children}
          </Toaster>
        </TooltipProvider>
      </body>
    </html>
  )
}
