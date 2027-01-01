"use client"

import { Trash2 } from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { StrategySummary } from "@/lib/types"
import { cn } from "@/lib/utils"
import { sayRange } from "./strategy-dates"
import { GOALS } from "./strategy-form"

interface SavedStrategiesProps {
  strategies: StrategySummary[]
  openId?: string
  onOpen: (id: string) => void
  onDelete: (id: string) => void
}

export function SavedStrategies({ strategies, openId, onOpen, onDelete }: SavedStrategiesProps) {
  if (!strategies.length) return <p className="text-sm text-muted-foreground">Nothing here yet. Every strategy you write is saved by itself.</p>
  return (
    <ul className="flex flex-col gap-3">
      {strategies.map(({ _id, brandName, input, calendar, advice }) => (
        <li key={_id} className={cn("flex items-start gap-2 rounded-xl border p-4", _id === openId && "border-primary")}>
          <button type="button" className="flex min-w-0 flex-1 flex-col gap-2 text-left" onClick={() => onOpen(_id)}>
            <span className="text-sm font-medium">{[brandName, sayRange(calendar.startDate, calendar.endDate)].filter(Boolean).join(", ")}</span>
            <span className="line-clamp-2 text-sm text-muted-foreground">{advice.overview}</span>
            <span className="flex flex-wrap gap-1.5">
              {input.goals.map((goal) => <Badge key={goal} variant="secondary">{GOALS.find((g) => g.id === goal)?.label}</Badge>)}
              <Badge variant="outline">{calendar.totalPosts} posts</Badge>
            </span>
          </button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Delete this strategy"><Trash2 /></Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this strategy?</AlertDialogTitle>
                <AlertDialogDescription>Its day by day plan and everything you ticked off go with it. Posts you already made stay.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep it</AlertDialogCancel>
                <AlertDialogAction onClick={() => onDelete(_id)}>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </li>
      ))}
    </ul>
  )
}
