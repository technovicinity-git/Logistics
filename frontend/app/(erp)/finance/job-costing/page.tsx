import type { Metadata } from "next"
import { JobCostingView } from "./job-costing-view"

export const metadata: Metadata = { title: "Job costing" }

export default function JobCostingPage() {
  return <JobCostingView />
}
