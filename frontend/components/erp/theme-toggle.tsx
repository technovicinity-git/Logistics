"use client"

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react"
import { setTheme, useTheme, type ThemePref } from "@/lib/theme"
import { cn } from "@/lib/utils"

const OPTIONS: { value: ThemePref; label: string; Icon: typeof SunIcon }[] = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "system", label: "System", Icon: MonitorIcon },
]

/** Segmented Light / Dark / System switch. `tone="inverse"` for dark headers. */
export function ThemeToggle({ className, tone = "default" }: { className?: string; tone?: "default" | "inverse" }) {
  const { pref } = useTheme()
  return (
    <div className={cn("flex rounded-md border p-0.5", tone === "inverse" && "border-white/25", className)} role="radiogroup" aria-label="Colour theme">
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = pref === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              "rounded p-1 transition-colors [&_svg]:size-3.5",
              tone === "inverse"
                ? on ? "bg-white/20 text-white" : "text-white/70 hover:text-white"
                : on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon aria-hidden />
          </button>
        )
      })}
    </div>
  )
}
