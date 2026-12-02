import type { Metadata } from "next"
import { RateCardsView } from "./rate-cards-view"

export const metadata: Metadata = { title: "Rate cards" }

export default function RateCardsPage() {
  return <RateCardsView />
}
