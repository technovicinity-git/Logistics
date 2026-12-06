"use client"

/* Field-operations pages: simulate losing connectivity and sync the actions saved on this device. */
import { CloudIcon, CloudOffIcon, RefreshCwIcon } from "lucide-react"
import { flush, setOffline, useOffline } from "@/lib/offline"
import { useSession } from "@/components/erp/session"
import { toast } from "@/components/ui/toast"
import { Button } from "@/components/ui/button"

export function OfflineToggle() {
  const { offline } = useOffline()
  return (
    <Button variant={offline ? "default" : "outline"} size="sm" onClick={() => setOffline(!offline)} aria-pressed={offline} title="Simulate losing connectivity (actions are saved on this device and synced later)">
      {offline ? <CloudOffIcon /> : <CloudIcon />} {offline ? "Offline" : "Online"}
    </Button>
  )
}

/** Banner shown while actions wait in the offline queue. */
export function SyncBanner() {
  const { perms } = useSession()
  const { queue, offline } = useOffline()
  if (!queue.length) return null
  const sync = () => {
    if (!perms) return
    setOffline(false)
    const r = flush(perms)
    toast.add({ title: r.failed.length ? `Synced ${r.synced}, ${r.failed.length} failed` : `Synced ${r.synced} queued action(s)`, description: r.failed.map((f) => `${f.a.label}: ${f.err.title}`).join("; ") || undefined, type: r.failed.length ? "error" : "success" })
  }
  return (
    <div className="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <span className="flex-1">{queue.length} action(s) saved on this device, waiting to sync</span>
      {!offline && <Button size="xs" variant="outline" onClick={sync}><RefreshCwIcon /> Sync now</Button>}
    </div>
  )
}
