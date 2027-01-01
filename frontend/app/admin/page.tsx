"use client"

import Link from "next/link"
import { AlertTriangle, KeyRound, Wrench } from "lucide-react"
import { LoadProblem, PageTitle, naira } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { adminApi } from "@/lib/api/admin"
import { PLAN_LABELS, type UserPlan } from "@/lib/user-context"

function Figure({ label, value, note }: { label: string; value: string | number; note: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="text-muted-foreground">{note}</CardContent>
    </Card>
  )
}

export default function AdminOverviewPage() {
  const { data, error, reload } = useLoad(adminApi.overview)

  if (error && !data) return <LoadProblem message={error} onRetry={reload} />
  if (!data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}
      </div>
    )
  }

  const { customers, revenue, posts, keys, setup, leadsThisWeek } = data
  const done = posts.published + posts.failed

  return (
    <>
      <PageTitle title="Overview" description="How PostFlow is doing, and what needs you." />

      {keys.waiting > 0 && (
        <Alert variant="destructive">
          <KeyRound />
          <AlertTitle>{keys.waiting} paying {keys.waiting === 1 ? "customer has" : "customers have"} no Zernio key</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            They cannot connect Instagram or LinkedIn yet. They get a key by themselves as soon as there is a free place.
            <Button variant="outline" size="sm" asChild><Link href="/admin/keys">Add a key</Link></Button>
          </AlertDescription>
        </Alert>
      )}
      {keys.withProblem > 0 && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>{keys.withProblem} Zernio {keys.withProblem === 1 ? "key does" : "keys do"} not work</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Posts of the customers on it do not go out.
            <Button variant="outline" size="sm" asChild><Link href="/admin/keys">Look at the keys</Link></Button>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Figure label="Customers" value={customers.total} note={`${customers.newThisMonth} new in 30 days${customers.suspended ? `, ${customers.suspended} suspended` : ""}`} />
        <Figure label="Income a month" value={naira(revenue.monthly)} note={`${revenue.paying} paying. Plans you gave are not counted`} />
        <Figure label="Posts this week" value={posts.published} note={done ? `${posts.failed} failed, ${posts.scheduled} waiting to go out` : `${posts.scheduled} waiting to go out`} />
        <Figure label="Leads this week" value={leadsThisWeek} note="Instagram and Google Maps" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Plans</CardTitle>
            <CardDescription>Who uses what, with the plans you gave by hand</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {(Object.keys(PLAN_LABELS) as UserPlan[]).map((plan) => {
              const count = customers.byPlan[plan] ?? 0
              return (
                <div key={plan} className="flex flex-col gap-1.5">
                  <div className="flex justify-between"><span>{PLAN_LABELS[plan]}</span><span className="text-muted-foreground tabular-nums">{count}</span></div>
                  <Progress value={customers.total ? (count / customers.total) * 100 : 0} aria-label={`${PLAN_LABELS[plan]}: ${count}`} />
                </div>
              )
            })}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Zernio places</CardTitle>
              <CardDescription>{keys.taken} of {keys.places} taken, on {keys.total} {keys.total === 1 ? "key" : "keys"}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-3">
              <Progress value={keys.places ? (keys.taken / keys.places) * 100 : 0} aria-label="Places taken" />
              <Button variant="outline" size="sm" asChild><Link href="/admin/keys">Manage keys</Link></Button>
            </CardContent>
          </Card>

          {setup.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Wrench className="size-4" />Not set up yet</CardTitle>
                <CardDescription>These are settings of the server, in its .env file</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex list-disc flex-col gap-2 pl-4 text-muted-foreground">
                  {setup.map((line) => <li key={line} className="break-words">{line}</li>)}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </>
  )
}
