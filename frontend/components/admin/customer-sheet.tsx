"use client"

import { useCallback, useState } from "react"
import { toast } from "sonner"
import { Confirm, LoadProblem, PLATFORM_NAMES, PlanBadge, accountProblem, dateOf, messageOf, timeOf, type Question } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { adminApi, type AdminCustomerDetail } from "@/lib/api/admin"
import { PLAN_LABELS, type UserPlan } from "@/lib/user-context"

// ─── Pieces ───────────────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </section>
  )
}

function Use({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <div className="flex justify-between">
        <span>{label}</span>
        <span className="text-muted-foreground tabular-nums">{used}{limit === -1 ? ", no limit" : ` of ${limit}`}</span>
      </div>
      {limit > 0 && <Progress value={Math.min(100, (used / limit) * 100)} aria-label={`${label}: ${used} of ${limit}`} />}
    </div>
  )
}

// ─── Plan ─────────────────────────────────────────────────────────────────────

const tomorrow = () => new Date(Date.now() + 24 * 60 * 60_000).toISOString().slice(0, 10)

function PlanForm({ customer, onDone }: { customer: AdminCustomerDetail["customer"]; onDone: () => void }) {
  const [plan, setPlan] = useState<UserPlan>(customer.plan)
  const [endsAt, setEndsAt] = useState("")
  const [busy, setBusy] = useState(false)

  const handleSave = async () => {
    setBusy(true)
    try {
      // The whole last day still counts
      toast.success(await adminApi.changePlan(customer._id, plan, plan !== "free" && endsAt ? new Date(`${endsAt}T23:59:59`).toISOString() : null))
      onDone()
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <FieldGroup>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="admin-plan">Plan</FieldLabel>
          <Select value={plan} onValueChange={(value) => setPlan(value as UserPlan)}>
            <SelectTrigger id="admin-plan"><SelectValue /></SelectTrigger>
            <SelectContent><SelectGroup>
              {Object.entries(PLAN_LABELS).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
            </SelectGroup></SelectContent>
          </Select>
        </Field>
        <Field data-disabled={plan === "free" || undefined}>
          <FieldLabel htmlFor="admin-plan-end">Last day</FieldLabel>
          <Input id="admin-plan-end" type="date" min={tomorrow()} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} disabled={plan === "free"} />
        </Field>
      </div>
      <Field>
        <FieldDescription>Without a last day the plan stays until you change it. With one, it ends up to 3 days later.</FieldDescription>
        <Button onClick={handleSave} disabled={busy || (plan === customer.plan && !endsAt)}>
          {busy && <Spinner data-icon="inline-start" />}
          Save plan
        </Button>
      </Field>
    </FieldGroup>
  )
}

// ─── The sheet ────────────────────────────────────────────────────────────────

interface CustomerSheetProps { id: string; onClose: () => void; onChanged: () => void }

export function CustomerSheet({ id, onClose, onChanged }: CustomerSheetProps) {
  const load = useCallback(() => adminApi.customer(id), [id])
  const { data, error, reload } = useLoad(load)
  const [question, setQuestion] = useState<(Question & { kind?: "suspend" | "key" }) | null>(null)
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)

  const handleDone = () => { reload(); onChanged() }

  const act = async (run: () => Promise<string>) => {
    setBusy(true)
    try {
      toast.success(await run())
      handleDone()
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }

  const askToTakeKey = (isForced: boolean): Question & { kind: "key" } => ({
    kind: "key",
    title: isForced ? "Zernio no longer accepts this key" : "Take the key from this customer?",
    description: isForced
      ? "Waiting posts cannot be stopped, so some may still go out. They will be marked that way for the customer. Take the key anyway?"
      : "Their Instagram and LinkedIn are disconnected and they have to connect again. Scheduled posts stay, but do not go out until then.",
    button: isForced ? "Take it anyway" : "Take the key",
    run: () => adminApi.takeKey(id, isForced),
  })

  const askToSuspend = (): Question & { kind: "suspend" } => ({
    kind: "suspend",
    title: "Suspend this customer?",
    description: "They are signed out at once and cannot sign in. Their posts, lead messages and WhatsApp messages stop. A running card subscription is not cancelled by this.",
    button: "Suspend",
    run: () => adminApi.suspend(id, reason),
  })

  const askToCancel = (): Question => ({
    title: "Cancel the card subscription?",
    description: "Paystack will not charge them again. The plan stays until the paid month is over.",
    button: "Cancel subscription",
    run: () => adminApi.cancelSubscription(id),
  })

  const customer = data?.customer

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="truncate">{customer?.name ?? "Customer"}</SheetTitle>
          <SheetDescription className="truncate">{customer?.email ?? "Loading"}</SheetDescription>
          {customer && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <PlanBadge plan={customer.plan} />
              {customer.paysByCard && <Badge variant="outline">Pays by card</Badge>}
              {!customer.isActive && <Badge variant="destructive">Suspended</Badge>}
            </div>
          )}
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4">
          {error && <LoadProblem message={error} onRetry={reload} />}
          {!data && !error && [0, 1, 2].map((i) => <Skeleton key={i} className="h-28 shrink-0" />)}
          {data && customer && (
            <>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[
                  ["Joined", dateOf(customer.createdAt)],
                  ["Last sign-in", dateOf(customer.lastLoginAt)],
                  ["Last payment", dateOf(customer.lastPaymentAt)],
                  ["Plan ends", customer.plan === "free" ? "Free plan" : customer.subscriptionExpiresAt ? dateOf(customer.subscriptionExpiresAt) : "No end date"],
                  ["Posts", `${data.posts.published ?? 0} out, ${data.posts.scheduled ?? 0} waiting, ${data.posts.failed ?? 0} failed`],
                  ["Leads", String(data.leads)],
                ].map(([label, value]) => (
                  <div key={label} className="flex flex-col gap-0.5"><dt className="text-muted-foreground">{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <Separator />

              <Section title="Plan">
                {customer.paysByCard ? (
                  <div className="flex flex-col items-start gap-3 text-sm text-muted-foreground">
                    Paystack sets this plan with every payment, so it can only be changed here after the subscription is cancelled.
                    <Button variant="outline" size="sm" onClick={() => setQuestion(askToCancel())}>Cancel subscription</Button>
                  </div>
                ) : <PlanForm key={`${customer.plan} ${customer.subscriptionExpiresAt}`} customer={customer} onDone={handleDone} />}
              </Section>
              <Separator />

              <Section title="Zernio key">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  {data.key ? (
                    <>
                      <span>{data.key.label} <span className="text-muted-foreground">ending in {data.key.hint}{data.key.isPinned && ", given by hand"}</span></span>
                      <Button variant="outline" size="sm" onClick={() => setQuestion(askToTakeKey(false))}>Take back</Button>
                    </>
                  ) : (
                    <>
                      <span className="text-muted-foreground">
                        {!customer.isActive ? "Not while suspended" : customer.plan === "free" ? "Comes with a paid plan" : "Waiting for a free place"}
                      </span>
                      <Button variant="outline" size="sm" disabled={busy || !customer.isActive} onClick={() => act(() => adminApi.giveKey(id))}>Give a key</Button>
                    </>
                  )}
                </div>
              </Section>

              <Section title="Connected accounts">
                {data.accounts.length === 0 && <p className="text-sm text-muted-foreground">None yet</p>}
                {data.accounts.map((account) => {
                  const problem = accountProblem(account)
                  return (
                    <div key={account._id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="min-w-0 truncate">{PLATFORM_NAMES[account.platform]} <span className="text-muted-foreground">{account.username}</span></span>
                      <div className="flex flex-wrap gap-1">
                        {account.isDirect && <Badge variant="secondary">Zernio</Badge>}
                        {account.hasCookie && <Badge variant="outline">Extension</Badge>}
                        {problem && <Badge variant="destructive">{problem}</Badge>}
                      </div>
                    </div>
                  )
                })}
              </Section>
              <Separator />

              <Section title="Used this month">
                <Use label="Posts" used={customer.usage.postsThisMonth} limit={customer.limits.posts} />
                <Use label="AI texts" used={customer.usage.aiGenerationsThisMonth} limit={customer.limits.ai} />
                <Use label="Leads" used={customer.usage.leadsThisMonth} limit={customer.limits.leads} />
                <Button variant="outline" size="sm" className="self-start" disabled={busy} onClick={() => act(() => adminApi.resetUsage(id))}>Set to zero</Button>
              </Section>
              <Separator />

              <Section title="Access">
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" disabled={busy || !customer.isActive} onClick={() => act(() => adminApi.sendPasswordLink(id))}>Send password link</Button>
                  {customer.isActive
                    ? <Button variant="destructive" size="sm" onClick={() => setQuestion(askToSuspend())}>Suspend</Button>
                    : <Button size="sm" disabled={busy} onClick={() => act(() => adminApi.reactivate(id))}>Make active again</Button>}
                </div>
              </Section>

              {data.history.length > 0 && (
                <>
                  <Separator />
                  <Section title="What was changed">
                    {data.history.map((entry) => (
                      <div key={entry._id} className="flex flex-col gap-0.5 text-sm">
                        <div className="flex justify-between gap-2"><span>{entry.action}</span><span className="shrink-0 text-muted-foreground">{timeOf(entry.createdAt)}</span></div>
                        {entry.detail && <span className="text-muted-foreground">{entry.detail}</span>}
                      </div>
                    ))}
                  </Section>
                </>
              )}
            </>
          )}
        </div>

        <Confirm
          question={question && {
            ...question,
            // Built here, so they use what was typed last
            ...(question.kind === "suspend" && {
              run: () => adminApi.suspend(id, reason),
              children: (
                <Field>
                  <FieldLabel htmlFor="admin-reason">Reason, only for your own records</FieldLabel>
                  <Textarea id="admin-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
                </Field>
              ),
            }),
          }}
          onClose={() => setQuestion(null)}
          onDone={handleDone}
          onError={(err) => (question?.kind === "key" && (err.details as { canForce?: boolean } | undefined)?.canForce ? askToTakeKey(true) : null)}
          onNext={(next) => setQuestion(next)}
        />
      </SheetContent>
    </Sheet>
  )
}
