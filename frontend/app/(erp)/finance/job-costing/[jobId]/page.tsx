import type { Metadata } from "next"
import { JobCostDetail } from "./job-cost-detail"

export const metadata: Metadata = { title: "Job cost sheet" }

export default function JobCostPage({ params }: { params: Promise<{ jobId: string }> }) {
  return <JobCostDetail params={params} />
}
