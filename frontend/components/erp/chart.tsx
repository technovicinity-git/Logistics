"use client"

/* Thin chart.js wrapper following the dataviz method: fixed categorical slot
 * order, thin marks with rounded data-ends, 2 px surface gaps, recessive grid,
 * hover tooltips on by default, legend only for ≥ 2 series, and a table view
 * for accessibility. */
import { useEffect, useRef, useState } from "react"
import {
  Chart, BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler,
  type ChartConfiguration,
} from "chart.js"
import { TableIcon, BarChart3Icon } from "lucide-react"
import { useTheme } from "@/lib/theme"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

Chart.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler)

export interface Series {
  label: string
  data: number[]
  /** categorical slot 1–8 (fixed order, never cycled) or a status role */
  slot?: number
  status?: "good" | "warning" | "serious" | "critical"
}

const cssVar = (name: string) => (typeof window === "undefined" ? "#999" : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#999")

export function ChartView({
  type = "bar",
  labels,
  series,
  horizontal = false,
  stacked = false,
  height = 240,
  format = (v: number) => v.toLocaleString("en-IN"),
  title,
  yLabel,
}: {
  type?: "bar" | "line"
  labels: string[]
  series: Series[]
  horizontal?: boolean
  stacked?: boolean
  height?: number
  format?: (v: number) => string
  title: string
  yLabel?: string
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [table, setTable] = useState(false)
  const { resolved: theme } = useTheme() // redraw with the other palette when the theme changes

  useEffect(() => {
    if (table || !ref.current) return
    const grid = cssVar("--viz-grid")
    const axis = cssVar("--viz-axis")
    const surface = cssVar("--card") || "#fff"
    const color = (s: Series, i: number) => cssVar(s.status ? `--status-${s.status}` : `--series-${s.slot ?? i + 1}`)
    const cfg: ChartConfiguration = {
      type,
      data: {
        labels,
        datasets: series.map((s, i) => ({
          label: s.label,
          data: s.data,
          backgroundColor: color(s, i),
          borderColor: type === "bar" ? surface : color(s, i),
          // 2 px surface gap between stacked segments
          borderWidth: type === "bar" ? (stacked ? (horizontal ? { right: 2 } : { top: 2 }) : 0) : 2,
          borderRadius: type === "bar" ? 4 : 0,
          borderSkipped: type === "bar" ? "start" : undefined,
          maxBarThickness: 28,
          pointRadius: type === "line" ? 3 : 0,
          pointHoverRadius: 5,
          pointBackgroundColor: color(s, i),
          pointBorderColor: surface,
          pointBorderWidth: 2,
          tension: 0.25,
        })) as never,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        indexAxis: horizontal ? "y" : "x",
        interaction: { mode: type === "line" ? "index" : "nearest", intersect: false },
        plugins: {
          legend: { display: series.length >= 2, position: "top", align: "start", labels: { boxWidth: 10, boxHeight: 10, color: cssVar("--foreground"), font: { size: 11 } } },
          tooltip: {
            backgroundColor: cssVar("--popover"),
            titleColor: cssVar("--foreground"),
            bodyColor: cssVar("--foreground"),
            borderColor: grid,
            borderWidth: 1,
            padding: 8,
            callbacks: { label: (c) => ` ${c.dataset.label}: ${format(Number(c.raw))}` },
          },
        },
        scales: {
          [horizontal ? "y" : "x"]: { type: "category", stacked, grid: { display: false }, border: { display: false }, ticks: { color: axis, font: { size: 11 } } },
          [horizontal ? "x" : "y"]: { type: "linear", stacked, beginAtZero: true, grid: { color: grid }, border: { display: false }, ticks: { color: axis, font: { size: 11 }, callback: (v: string | number) => format(Number(v)) }, title: { display: !!yLabel, text: yLabel ?? "", color: axis } },
        },
      },
    }
    const chart = new Chart(ref.current, cfg)
    return () => chart.destroy()
  }, [type, labels, series, horizontal, stacked, format, table, yLabel, theme])

  return (
    <figure className="relative">
      <button
        type="button"
        onClick={() => setTable((t) => !t)}
        className="absolute -top-1 right-0 z-10 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-pressed={table}
      >
        {table ? <BarChart3Icon className="size-3.5" /> : <TableIcon className="size-3.5" />} {table ? "Chart" : "Table"}
      </button>
      {table ? (
        <div className="max-h-[320px] overflow-auto pt-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-xs">{title}</TableHead>
                {series.map((s) => (
                  <TableHead key={s.label} className="text-right text-xs">{s.label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {labels.map((l, i) => (
                <TableRow key={l}>
                  <TableCell className="text-xs">{l}</TableCell>
                  {series.map((s) => (
                    <TableCell key={s.label} className="text-right text-xs tabular">{format(s.data[i] ?? 0)}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div style={{ height }} className="pt-5">
          <canvas ref={ref} role="img" aria-label={`${title} chart. Use the Table toggle for exact values.`} />
        </div>
      )}
    </figure>
  )
}
