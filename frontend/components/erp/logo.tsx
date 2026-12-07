/* Logistics ERP logo: stacked cargo cubes (navy, orange, grey) inside an orbit ring with two
 * circling arrows — goods moving in and out. On a white disc so it reads on light and dark backgrounds.
 * <LogoMark> is the round icon; <Logo> adds the wordmark. Pure SVG. */
import { cn } from "@/lib/utils"

export function LogoMark({ className, title = "Logistics ERP" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8 shrink-0", className)} role="img" aria-label={title}>
      <circle cx="32" cy="32" r="31.5" fill="#fff"/>
      <circle cx="32" cy="32" r="28.6" fill="none" stroke="#a3acb9" strokeWidth="2.2" strokeDasharray="38 7"/>
      <circle cx="11.9" cy="11.9" r="2.5" fill="#fff" stroke="#a3acb9" strokeWidth="1.8"/>
      <circle cx="52.1" cy="52.1" r="2.5" fill="#fff" stroke="#a3acb9" strokeWidth="1.8"/>
      <polygon points="32.0,24.6 38.41,28.3 32.0,32.0 25.59,28.3" fill="#eef1f5"/>
      <polygon points="25.59,28.3 32.0,32.0 32.0,39.4 25.59,35.7" fill="#c6cdd7"/>
      <polygon points="32.0,32.0 38.41,28.3 38.41,35.7 32.0,39.4" fill="#a3acb9"/>
      <polygon points="32.0,17.200000000000003 38.41,20.900000000000002 32.0,24.6 25.59,20.900000000000002" fill="#3c63a8"/>
      <polygon points="25.59,20.900000000000002 32.0,24.6 32.0,32.0 25.59,28.3" fill="#1f3b70"/>
      <polygon points="32.0,24.6 38.41,20.900000000000002 38.41,28.3 32.0,32.0" fill="#132849"/>
      <polygon points="38.41,28.300000000000004 44.82,32.0 38.41,35.7 32.00,32.0" fill="#eef1f5"/>
      <polygon points="32.00,32.0 38.41,35.7 38.41,43.1 32.00,39.400000000000006" fill="#c6cdd7"/>
      <polygon points="38.41,35.7 44.82,32.0 44.82,39.400000000000006 38.41,43.1" fill="#a3acb9"/>
      <polygon points="25.59,28.300000000000004 32.00,32.0 25.59,35.7 19.18,32.0" fill="#f9ad68"/>
      <polygon points="19.18,32.0 25.59,35.7 25.59,43.1 19.18,39.400000000000006" fill="#f07a1a"/>
      <polygon points="25.59,35.7 32.00,32.0 32.00,39.400000000000006 25.59,43.1" fill="#cc5a06"/>
      <polygon points="32.0,32.0 38.41,35.699999999999996 32.0,39.4 25.59,35.699999999999996" fill="#f9ad68"/>
      <polygon points="25.59,35.699999999999996 32.0,39.4 32.0,46.8 25.59,43.1" fill="#f07a1a"/>
      <polygon points="32.0,39.4 38.41,35.699999999999996 38.41,43.1 32.0,46.8" fill="#cc5a06"/>
      <path d="M9.99 36.68A22.5 22.5 0 0 0 52.78 40.63" fill="none" stroke="#f07a1a" strokeWidth="3.8" strokeLinecap="round"/>
      <polygon points="54.53,34.20 57.40,39.52 49.75,37.89" fill="#f07a1a" stroke="#f07a1a" strokeWidth="1.2" strokeLinejoin="round"/>
      <path d="M54.01 27.32A22.5 22.5 0 0 0 11.22 23.37" fill="none" stroke="#1f3b70" strokeWidth="3.8" strokeLinecap="round"/>
      <polygon points="9.47,29.80 6.60,24.48 14.25,26.11" fill="#1f3b70" stroke="#1f3b70" strokeWidth="1.2" strokeLinejoin="round"/>
    </svg>
  )
}

/** Mark + wordmark. `tone="inverse"` for dark backgrounds. */
export function Logo({ className, markClassName, tone = "default", tagline = true }: { className?: string; markClassName?: string; tone?: "default" | "inverse"; tagline?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      <span className="min-w-0 leading-tight">
        <span className={cn("block truncate text-sm font-semibold tracking-tight", tone === "inverse" ? "text-white" : "text-[#1f3b70] dark:text-white")}>
          Logistics <span className="text-[#f07a1a]">ERP</span>
        </span>
        {tagline && <span className={cn("block truncate text-[11px]", tone === "inverse" ? "text-white/60" : "text-muted-foreground")}>Freight · C&amp;F · Transport · WMS</span>}
      </span>
    </span>
  )
}
