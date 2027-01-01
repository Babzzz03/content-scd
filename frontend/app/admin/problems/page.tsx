"use client"

import { useState } from "react"
import { CheckCircle2 } from "lucide-react"
import { CustomerSheet } from "@/components/admin/customer-sheet"
import { LoadProblem, PLATFORM_NAMES, PageTitle, accountProblem, timeOf } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { adminApi } from "@/lib/api/admin"

interface RowProps { who: { _id: string; name: string } | null; what: string; when: string; why: string; onOpen: (id: string) => void }

function Row({ who, what, when, why, onOpen }: RowProps) {
  return (
    <li className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span>
          {who ? <Button variant="link" className="h-auto p-0" onClick={() => onOpen(who._id)}>{who.name}</Button> : "Deleted customer"}
          <span className="text-muted-foreground">, {what}</span>
        </span>
        <span className="text-xs text-muted-foreground">{timeOf(when)}</span>
      </div>
      <span className="break-words text-muted-foreground">{why}</span>
    </li>
  )
}

export default function AdminProblemsPage() {
  const { data, error, reload } = useLoad(adminApi.problems)
  const [openId, setOpenId] = useState<string | null>(null)

  return (
    <>
      <PageTitle title="Problems" description="Posts that failed in the last 14 days, and accounts that stopped working." />
      {error && <LoadProblem message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-64" />}
      {data && data.posts.length + data.accounts.length === 0 && (
        <Card><Empty><EmptyHeader>
          <EmptyMedia variant="icon"><CheckCircle2 /></EmptyMedia>
          <EmptyTitle>Nothing is wrong</EmptyTitle>
          <EmptyDescription>Failed posts and broken connections show up here.</EmptyDescription>
        </EmptyHeader></Empty></Card>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {data && data.posts.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Failed posts</CardTitle><CardDescription>{data.posts.length === 100 ? "The latest 100" : `${data.posts.length} in 14 days`}</CardDescription></CardHeader>
            <CardContent><ul className="flex flex-col gap-4">
              {data.posts.map((p) => <Row key={p._id} who={p.user} what={PLATFORM_NAMES[p.platform]} when={p.updatedAt} why={p.automationError || "No reason was saved"} onOpen={setOpenId} />)}
            </ul></CardContent>
          </Card>
        )}
        {data && data.accounts.length > 0 && (
          <Card>
            <CardHeader><CardTitle>Accounts</CardTitle><CardDescription>The customer has to fix these. Settings tells them how</CardDescription></CardHeader>
            <CardContent><ul className="flex flex-col gap-4">
              {data.accounts.map((a) => <Row key={a._id} who={a.user} what={`${PLATFORM_NAMES[a.platform]} ${a.username}`} when={a.updatedAt} why={accountProblem(a) ?? "Not working"} onOpen={setOpenId} />)}
            </ul></CardContent>
          </Card>
        )}
      </div>
      {openId && <CustomerSheet key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  )
}
