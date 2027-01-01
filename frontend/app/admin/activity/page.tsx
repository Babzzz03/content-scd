"use client"

import { useCallback, useState } from "react"
import { History } from "lucide-react"
import { LoadProblem, PageTitle, Pages, timeOf } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Card, CardContent } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { adminApi } from "@/lib/api/admin"

export default function AdminActivityPage() {
  const [page, setPage] = useState(1)
  const load = useCallback(() => adminApi.history(page), [page])
  const { data, error, reload } = useLoad(load)

  return (
    <>
      <PageTitle title="Activity" description="Everything an administrator changed. It cannot be edited." />
      {error && <LoadProblem message={error} onRetry={reload} />}
      {!data && !error && <Skeleton className="h-64" />}
      {data && data.actions.length === 0 && (
        <Card><Empty><EmptyHeader>
          <EmptyMedia variant="icon"><History /></EmptyMedia>
          <EmptyTitle>Nothing changed yet</EmptyTitle>
          <EmptyDescription>Plans, keys and suspensions are written down here.</EmptyDescription>
        </EmptyHeader></Empty></Card>
      )}
      {data && data.actions.length > 0 && (
        <>
          <Card><CardContent><ul className="flex flex-col gap-4">
            {data.actions.map((entry) => (
              <li key={entry._id} className="flex flex-col gap-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{entry.action}{entry.subject && <span className="font-normal text-muted-foreground">, {entry.subject}</span>}</span>
                  <span className="text-xs text-muted-foreground">{timeOf(entry.createdAt)} by {entry.admin?.name ?? "somebody"}</span>
                </div>
                {entry.detail && <span className="text-muted-foreground">{entry.detail}</span>}
              </li>
            ))}
          </ul></CardContent></Card>
          <Pages {...data} unit={data.total === 1 ? "change" : "changes"} onPage={setPage} />
        </>
      )}
    </>
  )
}
