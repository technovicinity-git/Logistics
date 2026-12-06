"use client"

import { useMemo } from "react"
import { useDB } from "@/lib/store"
import { ROLES_ENFORCED } from "@/lib/access-mode"
import { useSession } from "@/components/erp/session"

/** Trips assigned to the signed-in driver (employee linked to the user).
 * While roles are not enforced, Super Admin (not a driver) sees every dispatched trip. */
export function useMyTrips() {
  const db = useDB()
  const { perms } = useSession()
  return useMemo(() => {
    const me = db.employees.find((e) => e.user_id === perms?.user.id && !!e.licence_no)
    const mine = (driverId: string | null) => (me ? driverId === me.id : !ROLES_ENFORCED && !!driverId)
    return db.trips.filter((t) => mine(t.driver_id)).sort((a, b) => b.scheduled_start.localeCompare(a.scheduled_start))
  }, [db.employees, db.trips, perms])
}
