import { redirect } from "next/navigation"

/** Moved into Administration → Settings. */
export default function Page() {
  redirect("/admin/settings?tab=permissions")
}
