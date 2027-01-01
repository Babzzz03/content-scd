"use client"

import { useState } from "react"
import { CalendarPlus, Loader2, PenLine, RefreshCw } from "lucide-react"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Progress } from "@/components/ui/progress"
import { Textarea } from "@/components/ui/textarea"
import { POST_KINDS } from "@/lib/post-strategies"
import type { MarketingStrategy, PlannedPost, PlannedTask } from "@/lib/types"
import { cn } from "@/lib/utils"
import { addDays, sayDay, sayMinutes, sayRange, toDay } from "./strategy-dates"

const BLOCK_WEEKS = 4

const postKey = (post: PlannedPost) => `post-${post.slot}`

interface DayPlanProps {
  strategy: MarketingStrategy
  isPlanning: boolean
  onPlan: (options: { note?: string; redo?: boolean }) => Promise<boolean>
  onToggle: (key: string, isDone: boolean) => void
  onWrite: (post: PlannedPost) => void
}

export function DayPlan({ strategy, isPlanning, onPlan, onToggle, onWrite }: DayPlanProps) {
  const { calendar, plan } = strategy
  const [note, setNote] = useState("")
  const [isChanging, setIsChanging] = useState(false)
  const done = new Set(strategy.done)
  const today = toDay(new Date())

  const weeks = plan.flatMap((block) => block.weeks.map((week) => ({
    ...week,
    endDate: addDays(week.startDate, 6),
    posts: block.posts.filter((post) => post.week === week.week),
  })))
  const keys = weeks.flatMap((week) => [...week.tasks.map((t) => t.id), ...week.posts.map(postKey)])
  const doneCount = keys.filter((key) => done.has(key)).length
  const planned = plan.at(-1)?.toWeek ?? 0
  const left = calendar.weeks - planned
  const nextEnd = left === BLOCK_WEEKS + 1 ? calendar.weeks : Math.min(planned + BLOCK_WEEKS, calendar.weeks)
  const current = weeks.find((week) => today >= week.startDate && today <= week.endDate) ?? weeks.find((week) => week.startDate > today) ?? weeks.at(-1)

  const [openWeeks, setOpenWeeks] = useState(() => (current ? [String(current.week)] : []))

  const last = plan.at(-1)
  const lastTicked = last ? [...last.posts.map(postKey), ...last.weeks.flatMap((w) => w.tasks.map((t) => t.id))].filter((key) => !key.startsWith("first-") && done.has(key)).length : 0

  const submit = async (redo: boolean) => {
    if (await onPlan({ note: note.trim() || undefined, redo })) {
      // So the new weeks are not hidden behind a closed row
      if (!redo) setOpenWeeks((prev) => [...prev, String(planned + 1)])
      setNote("")
      setIsChanging(false)
    }
  }

  if (!plan.length) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Your day by day plan</CardTitle>
          <CardDescription>
            Every post and task of the first {Math.min(BLOCK_WEEKS, calendar.weeks)} weeks with its date, what to say and what to have ready. The weeks after that are planned when you get there, so they can use what worked.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button disabled={isPlanning} onClick={() => submit(false)}>
            {isPlanning ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <CalendarPlus data-icon="inline-start" />}
            {isPlanning ? "Planning, about half a minute" : "Make my day by day plan"}
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-muted-foreground">{doneCount} of {keys.length} done, up to week {planned} of {calendar.weeks}</p>
        <Progress value={keys.length ? (doneCount / keys.length) * 100 : 0} aria-label="Done so far" />
      </div>

      <Accordion type="multiple" value={openWeeks} onValueChange={setOpenWeeks} className="gap-3">
        {weeks.map((week) => {
          const weekKeys = [...week.tasks.map((t) => t.id), ...week.posts.map(postKey)]
          const days = [...new Set([...week.tasks.map((t) => t.date), ...week.posts.map((p) => p.date)])].sort()
          return (
            <AccordionItem key={week.week} value={String(week.week)} className="rounded-xl border px-4 not-last:border-b">
              <AccordionTrigger>
                <span className="flex min-w-0 flex-1 flex-col gap-1 pr-3 text-left">
                  <span className="flex flex-wrap items-center gap-2">
                    Week {week.week}
                    <span className="font-normal text-muted-foreground">{sayRange(week.startDate, week.endDate)}</span>
                    {week === current && week.startDate <= today && week.endDate >= today && <Badge>This week</Badge>}
                  </span>
                  {week.theme && <span className="font-normal text-muted-foreground">{week.theme}</span>}
                </span>
                <span className="mr-2 shrink-0 font-normal text-muted-foreground">{weekKeys.filter((key) => done.has(key)).length}/{weekKeys.length}</span>
              </AccordionTrigger>
              <AccordionContent className="flex h-auto flex-col gap-5 [&_p:not(:last-child)]:mb-0">
                {days.map((day) => (
                  <section key={day} aria-label={sayDay(day)} className="flex flex-col gap-2">
                    <h4 className={cn("text-xs font-medium", day === today ? "text-primary" : "text-muted-foreground")}>{sayDay(day)}{day === today && ", today"}</h4>
                    {week.tasks.filter((t) => t.date === day).map((task) => (
                      <TaskRow key={task.id} task={task} isDone={done.has(task.id)} onToggle={onToggle} />
                    ))}
                    {week.posts.filter((p) => p.date === day).map((post) => (
                      <PostRow key={post.slot} post={post} pillar={strategy.advice.contentPillars[post.pillar]?.name} isDone={done.has(postKey(post))} onToggle={onToggle} onWrite={onWrite} />
                    ))}
                  </section>
                ))}
              </AccordionContent>
            </AccordionItem>
          )
        })}
      </Accordion>

      <Card>
        <CardHeader>
          <CardTitle>{isChanging || !left ? `Change weeks ${last?.fromWeek} to ${last?.toWeek}` : planned + 1 === nextEnd ? `Plan week ${nextEnd}` : `Plan weeks ${planned + 1} to ${nextEnd}`}</CardTitle>
          <CardDescription>
            {isChanging || !left
              ? `These weeks are written again.${lastTicked ? ` The ${lastTicked} ticks you made in them are lost.` : ""}`
              : "Best done when you get there. Say how it went, and the next weeks build on it."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="plan-note" className="sr-only">{isChanging || !left ? "What should be different" : "How it went so far"}</Label>
          <Textarea
            id="plan-note"
            maxLength={1000}
            placeholder={isChanging || !left ? "For example: no videos, and more posts about prices" : "For example: the carousel about prices did best, and two people asked about delivery"}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            {isChanging || !left ? (
              <Button disabled={isPlanning || !note.trim()} onClick={() => submit(true)}>
                {isPlanning ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}
                {isPlanning ? "Planning, about half a minute" : "Write these weeks again"}
              </Button>
            ) : (
              <Button disabled={isPlanning} onClick={() => submit(false)}>
                {isPlanning ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <CalendarPlus data-icon="inline-start" />}
                {isPlanning ? "Planning, about half a minute" : "Plan these weeks"}
              </Button>
            )}
            {left > 0 && (
              <Button variant="ghost" disabled={isPlanning} onClick={() => setIsChanging((v) => !v)}>
                {isChanging ? "Cancel" : `Change weeks ${last?.fromWeek} to ${last?.toWeek} instead`}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function TaskRow({ task, isDone, onToggle }: { task: PlannedTask; isDone: boolean; onToggle: DayPlanProps["onToggle"] }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border p-3">
      <Checkbox id={task.id} className="mt-0.5" checked={isDone} onCheckedChange={(v) => onToggle(task.id, v === true)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={task.id} className={cn("text-sm leading-relaxed", isDone && "text-muted-foreground line-through")}>{task.task}</label>
        <p className="text-xs text-muted-foreground">About {sayMinutes(task.minutes)}{task.doneWhen && `. Done when: ${task.doneWhen}`}</p>
      </div>
    </div>
  )
}

function PostRow({ post, pillar, isDone, onToggle, onWrite }: { post: PlannedPost; pillar?: string; isDone: boolean } & Pick<DayPlanProps, "onToggle" | "onWrite">) {
  const key = postKey(post)
  return (
    <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3">
      <Checkbox id={key} className="mt-0.5" checked={isDone} onCheckedChange={(v) => onToggle(key, v === true)} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          <Badge variant="secondary">{PLATFORM_LABELS[post.platform]}</Badge>
          <Badge variant="outline" className="capitalize">{post.postType}</Badge>
          {post.isLaunch && <Badge>Launch day</Badge>}
          <span>{post.time}</span>
          <span>{[POST_KINDS.find((k) => k.id === post.kind)?.label, pillar].filter(Boolean).join(", ")}</span>
        </div>
        <label htmlFor={key} className={cn("text-sm font-medium leading-snug", isDone && "text-muted-foreground line-through")}>{post.title}</label>
        {!isDone && (
          <>
            {post.hook && <p className="text-sm">{post.hook}</p>}
            <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-muted-foreground">
              {post.points.map((point) => <li key={point}>{point}</li>)}
            </ul>
            {post.closing && <p className="text-sm">{post.closing}</p>}
            {post.needs && <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">Have ready:</span> {post.needs}</p>}
            <Button size="sm" variant="outline" className="self-start" onClick={() => onWrite(post)}>
              <PenLine data-icon="inline-start" /> Write this post
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
