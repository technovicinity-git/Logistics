"use client"

/* "Mark lost": confirm (Yes / No), then a required reason. */
import { useState } from "react"
import { XIcon } from "lucide-react"
import { markInquiryLost } from "@/lib/crm"
import { useRun } from "@/components/erp/actions"
import { useZodForm, ZForm, ZSubmit, ZTextarea } from "@/components/erp/rhf"
import { reason, z } from "@/lib/validation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const REASONS = ["Price too high", "Lost to a competitor", "Customer cancelled the shipment", "No response from the customer", "Service or route not offered"]

export function MarkLostButton({ inquiryId, inquiryNo }: { inquiryId: string; inquiryNo: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <XIcon /> Mark lost
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <MarkLostFlow inquiryId={inquiryId} inquiryNo={inquiryNo} onClose={() => setOpen(false)} />}</DialogContent>
      </Dialog>
    </>
  )
}

const schema = z.object({ reason: reason(10) })

function MarkLostFlow({ inquiryId, inquiryNo, onClose }: { inquiryId: string; inquiryNo: string; onClose: () => void }) {
  const run = useRun()
  const [confirmed, setConfirmed] = useState(false)
  const form = useZodForm(schema, { reason: "" })

  if (!confirmed)
    return (
      <>
        <DialogHeader>
          <DialogTitle>Mark {inquiryNo} as lost?</DialogTitle>
          <DialogDescription>The inquiry is closed and drops out of the open pipeline. Its cost sheets and quotations stay on file.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>No, keep it</Button>
          <Button variant="destructive" onClick={() => setConfirmed(true)} autoFocus>Yes, mark lost</Button>
        </DialogFooter>
      </>
    )

  return (
    <>
      <DialogHeader>
        <DialogTitle>Why was {inquiryNo} lost?</DialogTitle>
        <DialogDescription>The reason is saved on the inquiry and in the audit log, and feeds the win/loss analysis.</DialogDescription>
      </DialogHeader>
      <ZForm
        form={form}
        className="grid gap-3"
        onSubmit={async (v) => {
          if (await run((p) => markInquiryLost(inquiryId, v.reason, p), `${inquiryNo} marked lost`)) onClose()
        }}
      >
        <div className="flex flex-wrap gap-1.5" aria-label="Common reasons">
          {REASONS.map((r) => (
            <Button key={r} type="button" size="xs" variant="outline" onClick={() => form.setValue("reason", r, { shouldValidate: true, shouldDirty: true })}>
              {r}
            </Button>
          ))}
        </div>
        <ZTextarea name="reason" label="Reason" placeholder="e.g. Customer chose a competitor offering USD 150 less per container" autoFocus />
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setConfirmed(false)}>Back</Button>
          <ZSubmit variant="destructive">Mark lost</ZSubmit>
        </DialogFooter>
      </ZForm>
    </>
  )
}
