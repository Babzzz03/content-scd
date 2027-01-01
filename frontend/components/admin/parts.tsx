"use client"

import { useState } from "react"
import { AlertTriangle, ChevronLeft, ChevronRight } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ApiError } from "@/lib/api/client"
import type { Paged } from "@/lib/api/admin"
import { PLAN_LABELS, type UserPlan } from "@/lib/user-context"

// ─── Words ────────────────────────────────────────────────────────────────────

export const PLATFORM_NAMES = { x: "X", linkedin: "LinkedIn", instagram: "Instagram" }

export const dateOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "Never"

export const timeOf = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

export const naira = (amount: number) => `₦${amount.toLocaleString("en-NG")}`

export const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : "Something went wrong. Please try again."

const HEALTH: Record<string, string> = {
  checkpointed: "The platform asks who they are",
  rate_limited: "Asked to slow down",
  disabled: "Login no longer works",
}

export const accountProblem = (account: { needsReconnect: boolean; health: string; healthReason: string }) =>
  account.needsReconnect ? "Needs to connect again" : account.healthReason || HEALTH[account.health] || null

// ─── Small pieces ─────────────────────────────────────────────────────────────

export function PageTitle({ title, description, children }: { title: string; description: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="font-heading text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

export function LoadProblem({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertTriangle />
      <AlertTitle>This could not be loaded</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">
        {message}
        <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>
      </AlertDescription>
    </Alert>
  )
}

export function PlanBadge({ plan }: { plan: UserPlan }) {
  return <Badge variant={plan === "free" ? "outline" : "secondary"}>{PLAN_LABELS[plan]}</Badge>
}

export function Pages({ page, pages, total, unit, onPage }: Paged & { unit: string; onPage: (page: number) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{total.toLocaleString()} {unit}</span>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft /></Button>
          <span>Page {page} of {pages}</span>
          <Button variant="outline" size="icon-sm" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight /></Button>
        </div>
      )}
    </div>
  )
}

// ─── Asking before something is done ──────────────────────────────────────────

export interface Question {
  title: string
  description: string
  button: string
  /** Gives back the sentence to show */
  run: () => Promise<string>
  /** Extra fields, such as a reason */
  children?: React.ReactNode
}

interface ConfirmProps {
  question: Question | null
  onClose: () => void
  onDone: () => void
  /** Return another question when this error has a way forward */
  onError?: (err: ApiError) => Question | null
  onNext?: (question: Question) => void
}

export function Confirm({ question, onClose, onDone, onError, onNext }: ConfirmProps) {
  const [busy, setBusy] = useState(false)

  const handleRun = async (event: React.MouseEvent) => {
    // Stays open until we know it worked
    event.preventDefault()
    if (!question) return
    setBusy(true)
    try {
      toast.success(await question.run())
      onClose()
      onDone()
    } catch (err) {
      const next = err instanceof ApiError ? onError?.(err) : null
      if (next) onNext?.(next)
      else toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={Boolean(question)} onOpenChange={(open) => !open && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{question?.title}</AlertDialogTitle>
          <AlertDialogDescription>{question?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        {question?.children}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Go back</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={handleRun} disabled={busy}>
            {busy && <Spinner data-icon="inline-start" />}
            {question?.button}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
