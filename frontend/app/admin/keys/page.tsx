"use client"

import { useState } from "react"
import { Info, KeyRound, MoreHorizontal, Plus, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { CustomerSheet } from "@/components/admin/customer-sheet"
import { AddKeysDialog, EditKeyDialog, ReplaceKeyDialog } from "@/components/admin/key-dialogs"
import { Confirm, LoadProblem, PageTitle, PlanBadge, messageOf, timeOf, type Question } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { adminApi, type AdminKey } from "@/lib/api/admin"
import type { UserPlan } from "@/lib/user-context"

type Open = { kind: "add" } | { kind: "edit" | "replace"; item: AdminKey } | null

function Person({ person, onOpen }: { person: { _id: string; name: string; email: string; plan: UserPlan }; onOpen: (id: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <Button variant="link" className="h-auto max-w-full p-0" onClick={() => onOpen(person._id)}><span className="truncate">{person.name}</span></Button>
        <div className="truncate text-xs text-muted-foreground">{person.email}</div>
      </div>
      <PlanBadge plan={person.plan} />
    </div>
  )
}

export default function AdminKeysPage() {
  const { data, error, reload } = useLoad(adminApi.keys)
  const [open, setOpen] = useState<Open>(null)
  const [question, setQuestion] = useState<Question | null>(null)
  const [customerId, setCustomerId] = useState<string | null>(null)
  const [isChecking, setIsChecking] = useState(false)

  const handleCheck = async () => {
    setIsChecking(true)
    try {
      toast.success(await adminApi.checkKeys())
      await reload()
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setIsChecking(false)
    }
  }

  const askToRemove = (item: AdminKey): Question => ({
    title: `Remove ${item.label}?`,
    description: "Nobody posts through it. The key itself stays valid at Zernio until you delete it there.",
    button: "Remove",
    run: () => adminApi.removeKey(item._id),
  })

  return (
    <>
      <PageTitle title="Zernio keys" description="Customers who pay get a key with a free place by themselves, the oldest key first.">
        <Button variant="outline" onClick={handleCheck} disabled={isChecking || !data?.keys.length}>
          {isChecking ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
          Check all
        </Button>
        <Button onClick={() => setOpen({ kind: "add" })} disabled={!data}><Plus data-icon="inline-start" />Add keys</Button>
      </PageTitle>

      <Alert>
        <Info />
        <AlertTitle>One Zernio workspace has one limit, however many keys it has</AlertTitle>
        <AlertDescription>
          So a second key of the same workspace is refused here. To make room, put a card on a workspace at Zernio and raise
          its places. Opening more free Zernio accounts to get around the limit breaks their terms, and they can close
          them without warning, with your customers on them.
        </AlertDescription>
      </Alert>

      {error && <LoadProblem message={error} onRetry={reload} />}
      {!data && !error && <div className="grid gap-4 lg:grid-cols-2">{[0, 1].map((i) => <Skeleton key={i} className="h-48" />)}</div>}

      {data && data.waiting.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Waiting for a place</CardTitle>
            <CardDescription>They have a paid plan and cannot connect Instagram or LinkedIn yet</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {data.waiting.map((person) => <Person key={person._id} person={person} onOpen={setCustomerId} />)}
          </CardContent>
        </Card>
      )}

      {data && data.keys.length === 0 && (
        <Card><Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><KeyRound /></EmptyMedia>
            <EmptyTitle>No keys yet</EmptyTitle>
            <EmptyDescription>Without one, customers connect with the browser extension only.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button onClick={() => setOpen({ kind: "add" })}>Add keys</Button></EmptyContent>
        </Empty></Card>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        {data?.keys.map((item) => (
          <Card key={item._id}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {item.label}
                {item.problem ? <Badge variant="destructive">Does not work</Badge>
                  : item.isPaused ? <Badge variant="outline">No new customers</Badge>
                  : item.taken >= item.capacity ? <Badge variant="outline">Full</Badge>
                  : <Badge variant="secondary">Has room</Badge>}
              </CardTitle>
              <CardDescription>
                Ends in {item.hint}{item.checkedAt ? `. Checked ${timeOf(item.checkedAt)}` : ". Not checked yet"}
              </CardDescription>
              <CardAction>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Options for ${item.label}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent align="end"><DropdownMenuGroup>
                    <DropdownMenuItem onClick={() => setOpen({ kind: "edit", item })}>Name and places</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setOpen({ kind: "replace", item })}>Replace the key</DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" disabled={item.customers.length > 0} onClick={() => setQuestion(askToRemove(item))}>Remove</DropdownMenuItem>
                  </DropdownMenuGroup></DropdownMenuContent>
                </DropdownMenu>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {item.problem && <p className="text-destructive">{item.problem}</p>}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between gap-2">
                  <span>{item.taken} of {item.capacity} places taken</span>
                  {item.connected !== null && <span className="text-muted-foreground">{item.connected} connected at Zernio</span>}
                </div>
                <Progress value={(item.taken / item.capacity) * 100} aria-label="Places taken" />
              </div>
              {item.customers.length === 0
                ? <p className="text-muted-foreground">No customers on this key</p>
                : item.customers.map((person) => <Person key={person._id} person={person} onOpen={setCustomerId} />)}
            </CardContent>
          </Card>
        ))}
      </div>

      {data && open?.kind === "add" && <AddKeysDialog placesEach={data.placesEach} onClose={() => setOpen(null)} onDone={reload} />}
      {data && open?.kind === "edit" && <EditKeyDialog item={open.item} placesEach={data.placesEach} onClose={() => setOpen(null)} onDone={reload} />}
      {open?.kind === "replace" && <ReplaceKeyDialog item={open.item} onClose={() => setOpen(null)} onDone={reload} />}
      {customerId && <CustomerSheet key={customerId} id={customerId} onClose={() => setCustomerId(null)} onChanged={reload} />}
      <Confirm question={question} onClose={() => setQuestion(null)} onDone={reload} />
    </>
  )
}
