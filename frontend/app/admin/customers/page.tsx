"use client"

import { useCallback, useEffect, useState } from "react"
import { Search, Users } from "lucide-react"
import { CustomerSheet } from "@/components/admin/customer-sheet"
import { LoadProblem, PageTitle, Pages, PlanBadge, dateOf } from "@/components/admin/parts"
import { useLoad } from "@/components/admin/use-load"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { adminApi, type AdminCustomer } from "@/lib/api/admin"
import { PLAN_LABELS } from "@/lib/user-context"

const ALL = "all"

function KeyState({ customer }: { customer: AdminCustomer }) {
  if (customer.socialKey) return <Badge variant="secondary">Has a key</Badge>
  if (customer.plan !== "free" && customer.isActive) return <Badge variant="destructive">Waiting</Badge>
  return <span className="text-muted-foreground">None</span>
}

export default function AdminCustomersPage() {
  const [typed, setTyped] = useState("")
  const [filter, setFilter] = useState({ search: "", plan: ALL, status: ALL, page: 1 })
  const [openId, setOpenId] = useState<string | null>(null)

  // Not one question for every letter
  useEffect(() => {
    const timer = setTimeout(() => setFilter((f) => (f.search === typed.trim() ? f : { ...f, search: typed.trim(), page: 1 })), 300)
    return () => clearTimeout(timer)
  }, [typed])

  const load = useCallback(() => adminApi.customers({
    ...filter, plan: filter.plan === ALL ? "" : filter.plan, status: filter.status === ALL ? "" : filter.status,
  }), [filter])
  const { data, error, reload } = useLoad(load)

  return (
    <>
      <PageTitle title="Customers" description="Open a customer to change the plan, the key or the access." />

      <div className="flex flex-wrap gap-2">
        <InputGroup className="w-full sm:w-72">
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name or email" aria-label="Search customers" />
        </InputGroup>
        <Select value={filter.plan} onValueChange={(plan) => setFilter((f) => ({ ...f, plan, page: 1 }))}>
          <SelectTrigger aria-label="Plan"><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>
            <SelectItem value={ALL}>Every plan</SelectItem>
            {Object.entries(PLAN_LABELS).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>
        <Select value={filter.status} onValueChange={(status) => setFilter((f) => ({ ...f, status, page: 1 }))}>
          <SelectTrigger aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent><SelectGroup>
            <SelectItem value={ALL}>Everybody</SelectItem>
            <SelectItem value="paying">Paying</SelectItem>
            <SelectItem value="waiting">Waiting for a key</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
          </SelectGroup></SelectContent>
        </Select>
      </div>

      {error ? <LoadProblem message={error} onRetry={reload} /> : !data ? (
        <div className="flex flex-col gap-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : data.customers.length === 0 ? (
        <Card><Empty><EmptyHeader>
          <EmptyMedia variant="icon"><Users /></EmptyMedia>
          <EmptyTitle>Nobody found</EmptyTitle>
          <EmptyDescription>Change the search or the filters.</EmptyDescription>
        </EmptyHeader></Empty></Card>
      ) : (
        <>
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Customer</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead className="hidden sm:table-cell">Zernio key</TableHead>
                  <TableHead className="hidden md:table-cell">Last sign-in</TableHead>
                  <TableHead className="hidden md:table-cell">Joined</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.customers.map((c) => (
                  <TableRow key={c._id}>
                    <TableCell className="max-w-48 pl-4 sm:max-w-none">
                      <Button variant="link" className="h-auto max-w-full p-0" onClick={() => setOpenId(c._id)}>
                        <span className="truncate">{c.name}</span>
                      </Button>
                      <div className="truncate text-xs text-muted-foreground">{c.email}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <PlanBadge plan={c.plan} />
                        {!c.isActive && <Badge variant="destructive">Suspended</Badge>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell"><KeyState customer={c} /></TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{dateOf(c.lastLoginAt)}</TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{dateOf(c.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Pages {...data} unit={data.total === 1 ? "customer" : "customers"} onPage={(page) => setFilter((f) => ({ ...f, page }))} />
        </>
      )}

      {openId && <CustomerSheet key={openId} id={openId} onClose={() => setOpenId(null)} onChanged={reload} />}
    </>
  )
}
