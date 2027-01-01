"use client"

import { PenLine } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { MarketingStrategy, PlannedPost, Platform, PostTopic } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DayPlan } from "./day-plan"
import { addDays, sayDay, sayMinutes, sayRange } from "./strategy-dates"

interface StrategyViewProps {
  strategy: MarketingStrategy
  tab: string
  onTabChange: (tab: string) => void
  isPlanning: boolean
  onPlan: (options: { note?: string; redo?: boolean }) => Promise<boolean>
  onToggle: (key: string, isDone: boolean) => void
  onWriteTopic: (topic: PostTopic, about: string) => void
  onWritePost: (post: PlannedPost) => void
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "plan", label: "Day by day" },
  { id: "pillars", label: "Content pillars" },
  { id: "tactics", label: "Growth tactics" },
  { id: "roadmap", label: "Roadmap" },
  { id: "targets", label: "Targets" },
  { id: "tools", label: "Tools" },
]

export function StrategyView({ strategy, tab, onTabChange, isPlanning, onPlan, onToggle, onWriteTopic, onWritePost }: StrategyViewProps) {
  const { advice, calendar } = strategy
  const weekStart = (week: number) => addDays(calendar.startDate, (week - 1) * 7)
  const onPlatforms = (Object.entries(calendar.postsByPlatform) as [Platform, number][]).map(([p, count]) => `${count} on ${PLATFORM_LABELS[p]}`).join(", ")
  const sharesTotal = advice.contentPillars.reduce((sum, p) => sum + p.share, 0)

  return (
    <Tabs value={tab} onValueChange={onTabChange} className="gap-4">
      <div className="overflow-x-auto pb-1">
        <TabsList>{TABS.map(({ id, label }) => <TabsTrigger key={id} value={id} className="px-3">{label}</TabsTrigger>)}</TabsList>
      </div>

      <TabsContent value="overview" className="flex flex-col gap-4">
        {advice.answer && (
          <Card>
            <CardHeader><CardTitle>About what you asked</CardTitle></CardHeader>
            <CardContent className="leading-relaxed">{advice.answer}</CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>{sayRange(calendar.startDate, calendar.endDate)}</CardTitle>
            <CardDescription>
              {calendar.weeks} weeks, {calendar.totalPosts} posts ({onPlatforms}), {calendar.hoursPerWeek} hours a week
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 leading-relaxed">
            <p>{advice.overview}</p>
            {advice.knownFor && <p><span className="font-medium">What people should remember you for:</span> {advice.knownFor}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Start here: your first week</CardTitle>
            <CardDescription>Beside your first {calendar.postsPerWeek} posts.</CardDescription>
            {!strategy.plan.length && (
              <CardAction><Button size="sm" onClick={() => onTabChange("plan")}>Plan every day</Button></CardAction>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {advice.firstWeek.map((task, i) => {
              const key = `first-${i}`
              const isDone = strategy.done.includes(key)
              return (
                <div key={key} className="flex items-start gap-3 rounded-lg border p-3">
                  <Checkbox id={`overview-${key}`} className="mt-0.5" checked={isDone} onCheckedChange={(v) => onToggle(key, v === true)} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={`overview-${key}`} className={cn("leading-relaxed", isDone && "text-muted-foreground line-through")}>{task.task}</label>
                    <p className="text-xs text-muted-foreground">{sayDay(addDays(calendar.startDate, task.day - 1))}, about {sayMinutes(task.minutes)}{task.doneWhen && `. Done when: ${task.doneWhen}`}</p>
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Your {calendar.hoursPerWeek} hours each week</CardTitle>
              <CardDescription>In week 1 more of it goes to setting up.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {calendar.routine.map((item) => (
                <div key={item.task} className="flex items-start justify-between gap-4">
                  <div className="flex flex-col gap-0.5">
                    <p>{item.task}</p>
                    <p className="text-xs text-muted-foreground">{item.detail}</p>
                  </div>
                  <span className="shrink-0 font-medium">{sayMinutes(item.minutes)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          {advice.assumptions.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>What this plan assumes</CardTitle>
                <CardDescription>Is one wrong? Say so under &quot;What do you want to achieve?&quot; and write a new strategy.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="flex list-disc flex-col gap-2 pl-4">{advice.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </CardContent>
            </Card>
          )}
        </div>
      </TabsContent>

      <TabsContent value="plan">
        <DayPlan key={strategy._id} strategy={strategy} isPlanning={isPlanning} onPlan={onPlan} onToggle={onToggle} onWrite={onWritePost} />
      </TabsContent>

      <TabsContent value="pillars" className="flex flex-col gap-4">
        {advice.contentPillars.map((pillar) => (
          <Card key={pillar.name}>
            <CardHeader>
              <CardTitle>{pillar.name}</CardTitle>
              <CardDescription>{pillar.description}</CardDescription>
              <CardAction><Badge variant="secondary">About {Math.round((pillar.share / sharesTotal) * 100)}% of your posts</Badge></CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {pillar.why && <p><span className="font-medium">Why it works:</span> {pillar.why}</p>}
              {pillar.topics.map((topic) => (
                <div key={topic.title} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="font-medium leading-snug">{topic.title}</p>
                    <p className="text-xs text-muted-foreground">{PLATFORM_LABELS[topic.platform]}, {topic.postType}{topic.needs && `. Have ready: ${topic.needs}`}</p>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0 self-start sm:self-center" onClick={() => onWriteTopic(topic, pillar.description)}>
                    <PenLine data-icon="inline-start" /> Write this post
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </TabsContent>

      <TabsContent value="tactics" className="flex flex-col gap-4">
        {advice.growthTactics.map((tactic) => (
          <Card key={tactic.title}>
            <CardHeader>
              <CardTitle>{tactic.title}</CardTitle>
              <CardDescription>{tactic.why}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                <Badge>Start {sayDay(weekStart(tactic.week))}</Badge>
                {tactic.platform && <Badge variant="secondary">{PLATFORM_LABELS[tactic.platform]}</Badge>}
                <Badge variant="outline">Effort: {tactic.effort}</Badge>
                <Badge variant="outline">Effect: {tactic.impact}</Badge>
              </div>
              <ol className="flex list-decimal flex-col gap-2 pl-5 leading-relaxed">{tactic.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              {tactic.doneWhen && <p className="text-muted-foreground"><span className="font-medium text-foreground">Done when:</span> {tactic.doneWhen}</p>}
            </CardContent>
          </Card>
        ))}
      </TabsContent>

      <TabsContent value="roadmap" className="flex flex-col gap-4">
        {calendar.phases.map((phase, i) => {
          const own = advice.phases[i]
          return (
            <Card key={phase.name}>
              <CardHeader>
                <CardTitle>{i + 1}. {phase.name}</CardTitle>
                <CardDescription>{own.focus}</CardDescription>
                <CardAction><Badge variant="secondary">{sayRange(phase.startDate, phase.endDate)}</Badge></CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {own.milestones.map((m) => (
                  <div key={m.action} className="flex flex-col gap-1 border-l-2 pl-3">
                    <p className="text-xs text-muted-foreground">Week {m.week}, {sayRange(weekStart(m.week), addDays(weekStart(m.week), 6))}</p>
                    <p className="leading-relaxed">{m.action}</p>
                    {m.doneWhen && <p className="text-xs text-muted-foreground">Done when: {m.doneWhen}</p>}
                  </div>
                ))}
                {own.doneWhen && <p className="text-muted-foreground"><span className="font-medium text-foreground">{i < calendar.phases.length - 1 ? "Ready for the next phase when:" : "You got there when:"}</span> {own.doneWhen}</p>}
              </CardContent>
            </Card>
          )
        })}
      </TabsContent>

      <TabsContent value="targets" className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Your check days</CardTitle>
            <CardDescription>Write down every number below on these days, and compare it with the time before.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">{calendar.checkpoints.map((c) => <Badge key={c.date} variant="secondary">{sayDay(c.date)}</Badge>)}</CardContent>
        </Card>
        {calendar.targets.map((target) => (
          <Card key={target.metric}>
            <CardHeader>
              <CardTitle>{target.metric}</CardTitle>
              <CardDescription>{target.target}</CardDescription>
              {target.isInYourHands && <CardAction><Badge variant="outline">In your hands</Badge></CardAction>}
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p><span className="font-medium">Where to look:</span> {target.howToMeasure}</p>
              <p><span className="font-medium">When you are behind:</span> {target.ifBehind}</p>
            </CardContent>
          </Card>
        ))}
      </TabsContent>

      <TabsContent value="tools" className="flex flex-col gap-4">
        <p className="text-muted-foreground">Writing, designing, scheduling and finding posts to comment on all happen in PostFlow. These help with the rest.</p>
        {advice.tools.map((tool) => (
          <Card key={tool.name}>
            <CardHeader>
              <CardTitle>{tool.name}</CardTitle>
              <CardDescription>{tool.category}</CardDescription>
              <CardAction><Badge variant="secondary">{tool.pricing}</Badge></CardAction>
            </CardHeader>
            <CardContent>{tool.use}</CardContent>
          </Card>
        ))}
      </TabsContent>
    </Tabs>
  )
}
