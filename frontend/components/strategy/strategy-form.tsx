"use client"

import { useState } from "react"
import { Loader2, Sparkles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { InstagramIcon, LinkedInIcon, XIcon } from "@/components/ui/platform-icons"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useBrandVoice as useSavedBrandVoice } from "@/hooks/use-brand-voice"
import type { BudgetRange, BusinessStage, MarketingGoal, MarketingStrategyInput, Platform, StrategyTimeline, Workload } from "@/lib/types"
import { cn } from "@/lib/utils"
import { addDays, nextMonday, toDay } from "./strategy-dates"

export const GOALS: { id: MarketingGoal; label: string }[] = [
  { id: "grow-followers", label: "Grow followers" },
  { id: "increase-engagement", label: "More likes and comments" },
  { id: "drive-traffic", label: "Website visits" },
  { id: "product-launch", label: "Launch a product" },
  { id: "brand-awareness", label: "Become known" },
  { id: "lead-generation", label: "Get enquiries" },
]

const PLATFORMS: { id: Platform; label: string; Icon: React.ElementType }[] = [
  { id: "x", label: "X", Icon: XIcon },
  { id: "linkedin", label: "LinkedIn", Icon: LinkedInIcon },
  { id: "instagram", label: "Instagram", Icon: InstagramIcon },
]

// The same numbers as WORKLOADS in backend/src/services/strategyCalendar.js
const WORKLOADS: { id: Workload; label: string; hint: string }[] = [
  { id: "light", label: "2 hours", hint: "3 posts" },
  { id: "steady", label: "5 hours", hint: "5 posts" },
  { id: "full", label: "10 hours", hint: "8 posts" },
]

export const TIMELINES: { id: StrategyTimeline; label: string; weeks: number }[] = [
  { id: "1-month", label: "4 weeks", weeks: 4 },
  { id: "3-months", label: "3 months", weeks: 13 },
  { id: "6-months", label: "6 months", weeks: 26 },
  { id: "1-year", label: "1 year", weeks: 52 },
]

const STAGES: { id: BusinessStage; label: string; hint: string }[] = [
  { id: "startup", label: "Startup", hint: "Few customers yet" },
  { id: "growing", label: "Growing", hint: "Gaining traction" },
  { id: "established", label: "Established", hint: "Steady customers" },
  { id: "scaling", label: "Scaling", hint: "Expanding quickly" },
]

const BUDGETS: { id: BudgetRange; label: string; hint: string }[] = [
  { id: "bootstrap", label: "None", hint: "Free things only" },
  { id: "low", label: "Low", hint: "Under $100 a month" },
  { id: "medium", label: "Medium", hint: "$100 to $500 a month" },
  { id: "enterprise", label: "High", hint: "Over $500 a month" },
]

interface Option<T extends string> {
  id: T
  label: string
  hint?: string
  Icon?: React.ElementType
}

const ITEM = "h-auto min-h-9 flex-col items-start justify-center gap-0.5 whitespace-normal rounded-lg border px-3 py-2 text-left text-xs data-[state=on]:border-primary"

interface OptionsProps<T extends string, V> {
  label: string
  options: Option<T>[]
  columns?: string
  value: V
  onChange: (value: V) => void
}

const itemsFor = <T extends string>(options: Option<T>[]) => options.map(({ id, label, hint, Icon }) => (
  <ToggleGroupItem key={id} value={id} className={ITEM}>
    <span className="flex items-center gap-1.5 font-medium">{Icon && <Icon className="size-3.5" />}{label}</span>
    {hint && <span className="text-[11px] font-normal text-muted-foreground">{hint}</span>}
  </ToggleGroupItem>
))

function PickOne<T extends string>({ label, options, columns = "grid-cols-2", value, onChange }: OptionsProps<T, T>) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      {/* Pressing the chosen one again gives an empty value, and one is always needed */}
      <ToggleGroup type="single" spacing={2} aria-label={label} className={cn("grid w-full", columns)} value={value} onValueChange={(v) => v && onChange(v as T)}>
        {itemsFor(options)}
      </ToggleGroup>
    </div>
  )
}

function PickMany<T extends string>({ label, options, columns = "grid-cols-2", value, onChange }: OptionsProps<T, T[]>) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <ToggleGroup type="multiple" spacing={2} aria-label={label} className={cn("grid w-full", columns)} value={value} onValueChange={(v) => onChange(v as T[])}>
        {itemsFor(options)}
      </ToggleGroup>
    </div>
  )
}

const firstInput = (): MarketingStrategyInput => ({
  goals: ["grow-followers", "increase-engagement"],
  platforms: ["x", "instagram"],
  timeline: "3-months",
  startDate: nextMonday(),
  launchDate: "",
  workload: "steady",
  budget: "bootstrap",
  businessStage: "growing",
  followers: {},
  useBrandVoice: true,
  request: "",
})

interface StrategyFormProps {
  /** What the strategy on screen was made from */
  initial?: MarketingStrategyInput
  isWriting: boolean
  onSubmit: (input: MarketingStrategyInput) => void
}

export function StrategyForm({ initial, isWriting, onSubmit }: StrategyFormProps) {
  const today = toDay(new Date())
  const [input, setInput] = useState<MarketingStrategyInput>(() => {
    const usual = firstInput()
    return initial ? { ...usual, ...initial, startDate: initial.startDate >= today ? initial.startDate : usual.startDate } : usual
  })
  const { hasBrandVoice, isLoading: isBrandLoading } = useSavedBrandVoice()
  const set = (change: Partial<MarketingStrategyInput>) => setInput((prev) => ({ ...prev, ...change }))

  const weeks = TIMELINES.find((t) => t.id === input.timeline)?.weeks ?? 13
  const lastDay = input.startDate ? addDays(input.startDate, weeks * 7 - 1) : undefined
  const isLaunch = input.goals.includes("product-launch")
  const isLaunchOutside = isLaunch && Boolean(input.launchDate && lastDay && (input.launchDate < input.startDate || input.launchDate > lastDay))
  const isReady = input.goals.length > 0 && input.platforms.length > 0 && input.startDate >= today && !isLaunchOutside

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (isReady) onSubmit({ ...input, launchDate: isLaunch ? input.launchDate : "" })
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="strategy-request">What do you want to achieve?</Label>
        <Textarea
          id="strategy-request"
          className="min-h-24"
          maxLength={2000}
          placeholder="For example: I launch wedding cakes at the end of the month and want my first orders. I only have evenings, and I do not like being on camera."
          value={input.request}
          onChange={(e) => set({ request: e.target.value })}
        />
        <p className="text-xs text-muted-foreground">Optional, and it makes the biggest difference. Ask for anything, and it is answered first.</p>
      </div>

      <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="strategy-brand">Use Brand Voice</Label>
          <p className="text-xs text-muted-foreground">
            {hasBrandVoice || isBrandLoading ? "So the plan is about your products and your customers." : "Fill in Brand Voice first, or the plan cannot know what you sell."}
          </p>
        </div>
        <Switch id="strategy-brand" checked={input.useBrandVoice} onCheckedChange={(useBrandVoice) => set({ useBrandVoice })} />
      </div>

      <PickMany label="Goals" options={GOALS} value={input.goals} onChange={(goals) => set({ goals })} />
      {isLaunch && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="strategy-launch">Launch day</Label>
          <Input id="strategy-launch" type="date" min={input.startDate} max={lastDay} aria-invalid={isLaunchOutside} value={input.launchDate ?? ""} onChange={(e) => set({ launchDate: e.target.value })} />
          <p className={isLaunchOutside ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>
            {isLaunchOutside ? "This day is outside the plan. Choose another day or a longer plan." : "The plan builds up to it, and one post goes out on the day itself."}
          </p>
        </div>
      )}
      <PickMany label="Platforms" options={PLATFORMS} columns="grid-cols-3" value={input.platforms} onChange={(platforms) => set({ platforms })} />

      {input.platforms.length > 0 && (
        <div className="flex flex-col gap-2">
          <Label>Followers today</Label>
          <div className="grid grid-cols-3 gap-2">
            {PLATFORMS.filter((p) => input.platforms.includes(p.id)).map(({ id, label }) => (
              <Input
                key={id}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                aria-label={`Followers on ${label}`}
                placeholder={label}
                value={input.followers[id] ?? ""}
                onChange={(e) => set({ followers: { ...input.followers, [id]: e.target.value === "" ? undefined : Math.max(0, Math.round(Number(e.target.value))) } })}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Optional. With it, your targets start from your real numbers.</p>
        </div>
      )}

      <PickOne label="Time you have each week" options={WORKLOADS} columns="grid-cols-3" value={input.workload} onChange={(workload) => set({ workload })} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="strategy-start">Start day</Label>
        <Input id="strategy-start" type="date" required min={today} value={input.startDate} onChange={(e) => set({ startDate: e.target.value })} />
      </div>
      <PickOne label="How long" options={TIMELINES} value={input.timeline} onChange={(timeline) => set({ timeline })} />
      <PickOne label="Where the business is" options={STAGES} value={input.businessStage} onChange={(businessStage) => set({ businessStage })} />
      <PickOne label="Marketing budget" options={BUDGETS} value={input.budget} onChange={(budget) => set({ budget })} />

      <Button type="submit" disabled={!isReady || isWriting}>
        {isWriting ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Sparkles data-icon="inline-start" />}
        {isWriting ? "Writing your strategy" : initial ? "Write a new strategy" : "Write my strategy"}
      </Button>
    </form>
  )
}
