import type { Metadata } from "next"
import { JobDetail } from "./job-detail"

export const metadata: Metadata = { title: "Job file" }

export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  return <JobDetail params={params} />
}
