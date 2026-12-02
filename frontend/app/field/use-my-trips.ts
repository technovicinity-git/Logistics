"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { useSession } from "@/components/erp/session"

/** Trips assigned to the signed-in driver (employee linked to the user). */
export function useMyTrips() {
  const db = useDB()
  const { perms } = useSession()
  return useMemo(() => {
    const me = db.employees.find((e) => e.user_id === perms?.user.id)
    return db.trips.filter((t) => me && t.driver_id === me.id).sort((a, b) => b.scheduled_start.localeCompare(a.scheduled_start))
  }, [db.employees, db.trips, perms])
}
