"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { subscriptionApi, type CurrentSubscription } from "@/lib/api/subscription"

const dateOf = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })

interface CancelSubscriptionProps {
  current: CurrentSubscription
  onCancelled: (current: CurrentSubscription) => void
}

export function CancelSubscription({ current, onCancelled }: CancelSubscriptionProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { plan, subscriptionStatus, subscriptionExpiresAt } = current
  const until = subscriptionExpiresAt && dateOf(subscriptionExpiresAt)

  // Plans given by hand have no end date and nothing to cancel
  if (plan === "free" || !until) return null

  if (subscriptionStatus === "cancelled") {
    return (
      <p className="text-center text-sm text-muted-foreground">
        Your subscription is cancelled. Your {plan} plan works until {until}, and you will not be charged again.
      </p>
    )
  }

  const handleCancel = async (event: React.MouseEvent) => {
    // Stays open until we know it worked
    event.preventDefault()
    setBusy(true)
    try {
      const { data } = await subscriptionApi.cancel()
      onCancelled(data)
      setIsOpen(false)
      toast.success("Subscription cancelled", { description: `Your plan works until ${until}.` })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel. Please try again.", { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-center gap-2 text-sm text-muted-foreground">
      <p>{subscriptionStatus === "past_due" ? "Your last payment did not go through." : `Your next payment is on ${until}.`}</p>
      <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm">Cancel subscription</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel your subscription?</AlertDialogTitle>
            <AlertDialogDescription>
              You will not be charged again. Your plan keeps working until {until}, and then your account becomes free.
              Your posts and brand voice stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep my plan</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleCancel} disabled={busy}>
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Cancel subscription
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
