"use client"

import { useEffect, useRef, useState } from "react"
import { Loader2, TrendingUp } from "lucide-react"
import { toast } from "sonner"
import { PostWizard, type PostWizardPrefill } from "@/components/post-wizard/post-wizard"
import { SavedStrategies } from "@/components/strategy/saved-strategies"
import { toDate } from "@/components/strategy/strategy-dates"
import { StrategyForm } from "@/components/strategy/strategy-form"
import { StrategyView } from "@/components/strategy/strategy-view"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { strategiesApi } from "@/lib/api/strategies"
import type { MarketingStrategy, MarketingStrategyInput, PlannedPost, PostTopic, StrategySummary } from "@/lib/types"
import { cn } from "@/lib/utils"

type Panel = "strategy" | "form" | "saved"

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

export default function MarketingStrategyPage() {
  const [strategy, setStrategy] = useState<MarketingStrategy | null>(null)
  const [saved, setSaved] = useState<StrategySummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isWriting, setIsWriting] = useState(false)
  const [isPlanning, setIsPlanning] = useState(false)
  const [panel, setPanel] = useState<Panel>("form")
  const [tab, setTab] = useState("overview")
  const topRef = useRef<HTMLDivElement>(null)
  const [writing, setWriting] = useState<{ prefill: PostWizardPrefill; doneKey?: string } | null>(null)

  // Opens where they stopped
  useEffect(() => {
    strategiesApi.list()
      .then(async (list) => {
        setSaved(list)
        if (!list.length) return
        setStrategy(await strategiesApi.get(list[0]._id))
        setPanel("strategy")
      })
      .catch((err) => toast.error(messageOf(err)))
      .finally(() => setIsLoading(false))
  }, [])

  const show = (next: MarketingStrategy) => {
    setStrategy(next)
    setTab("overview")
    setPanel("strategy")
  }

  const handleSubmit = async (input: MarketingStrategyInput) => {
    setIsWriting(true)
    setPanel("strategy")
    // The button is far down the form, and the strategy starts at the top
    topRef.current?.scrollIntoView()
    try {
      const next = await strategiesApi.create(input)
      setSaved((prev) => [next, ...prev])
      show(next)
      toast.success("Your strategy is ready and saved")
    } catch (err) {
      setPanel("form")
      toast.error("The strategy was not written", { description: messageOf(err) })
    } finally {
      setIsWriting(false)
    }
  }

  const handleOpen = async (id: string) => {
    if (id === strategy?._id) return setPanel("strategy")
    try {
      show(await strategiesApi.get(id))
    } catch (err) {
      toast.error(messageOf(err))
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await strategiesApi.remove(id)
      setSaved((prev) => prev.filter((s) => s._id !== id))
      if (strategy?._id === id) setStrategy(null)
    } catch (err) {
      toast.error(messageOf(err))
    }
  }

  // By then another strategy can be open, and the answer belongs to the one that asked
  const update = (id: string, change: (prev: MarketingStrategy) => MarketingStrategy) =>
    setStrategy((prev) => (prev?._id === id ? change(prev) : prev))

  const handlePlan = async (options: { note?: string; redo?: boolean }) => {
    if (!strategy) return false
    setIsPlanning(true)
    try {
      const next = await strategiesApi.planWeeks(strategy._id, options)
      update(next._id, () => next)
      return true
    } catch (err) {
      toast.error("The plan was not written", { description: messageOf(err) })
      return false
    } finally {
      setIsPlanning(false)
    }
  }

  const tick = (key: string, isDone: boolean) => (prev: MarketingStrategy) => ({
    ...prev,
    done: isDone ? [...new Set([...prev.done, key])] : prev.done.filter((k) => k !== key),
  })

  const handleToggle = async (key: string, isDone: boolean) => {
    if (!strategy) return
    update(strategy._id, tick(key, isDone))
    try {
      await strategiesApi.setDone(strategy._id, key, isDone)
    } catch (err) {
      update(strategy._id, tick(key, !isDone))
      toast.error("That could not be saved", { description: messageOf(err) })
    }
  }

  const prefillFor = ({ title, platform, postType, kind }: PostTopic, caption: string): PostWizardPrefill =>
    ({ platform, postType, topic: title, kind, caption, hashtags: [] })

  const handleWritePost = (post: PlannedPost) => setWriting({
    prefill: {
      ...prefillFor(post, [post.hook && `First line: ${post.hook}`, ...post.points, post.closing && `Last line: ${post.closing}`].filter(Boolean).join("\n")),
      scheduleFor: toDate(post.date, post.time),
    },
    doneKey: `post-${post.slot}`,
  })

  const form = (
    <StrategyForm key={strategy?._id ?? "new"} initial={strategy?.input} isWriting={isWriting} onSubmit={handleSubmit} />
  )

  return (
    <div ref={topRef} className="flex min-h-0 flex-1 scroll-mt-16 flex-col">
      <div data-tour="page-marketing-strategy" className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b bg-background px-4 py-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10"><TrendingUp className="size-5 text-primary" /></div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold leading-tight sm:text-xl">Marketing Strategy</h1>
            <p className="text-xs text-muted-foreground">What to do, on which day, and why</p>
          </div>
        </div>
        <div className="flex gap-2">
          {strategy && panel !== "strategy" && <Button size="sm" variant="outline" onClick={() => setPanel("strategy")}>Back to strategy</Button>}
          {strategy && panel === "strategy" && !isWriting && <Button size="sm" variant="outline" className="lg:hidden" onClick={() => setPanel("form")}>New strategy</Button>}
          {panel !== "saved" && !isWriting && <Button size="sm" variant="outline" disabled={isLoading} onClick={() => setPanel("saved")}>Saved ({saved.length})</Button>}
        </div>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-4 p-4 sm:p-6"><Skeleton className="h-10 w-full" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
      ) : (
        <div className="flex flex-col gap-6 p-4 sm:p-6 lg:flex-row lg:items-start">
          <aside className={cn("w-full shrink-0 lg:block lg:w-80", panel !== "form" && "hidden")}>{form}</aside>
          <div className={cn("min-w-0 flex-1 lg:block", panel === "form" && "hidden")}>
            {isWriting ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border p-12 text-center">
                <Loader2 className="size-8 animate-spin text-primary" />
                <p className="text-sm font-medium">Writing your strategy</p>
                <p className="text-xs text-muted-foreground">It is checked before you see it, so this takes up to a minute.</p>
              </div>
            ) : panel === "saved" ? (
              <SavedStrategies strategies={saved} openId={strategy?._id} onOpen={handleOpen} onDelete={handleDelete} />
            ) : strategy ? (
              <StrategyView
                strategy={strategy}
                tab={tab}
                onTabChange={setTab}
                isPlanning={isPlanning}
                onPlan={handlePlan}
                onToggle={handleToggle}
                onWriteTopic={(topic, about) => setWriting({ prefill: prefillFor(topic, about) })}
                onWritePost={handleWritePost}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-12 text-center">
                <TrendingUp className="size-8 text-muted-foreground" />
                <p className="font-medium">Your strategy appears here</p>
                <p className="max-w-sm text-sm text-muted-foreground">Real dates, targets from your own numbers, and a day by day plan whose posts open ready to write.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {writing && (
        <PostWizard
          platform={writing.prefill.platform}
          open
          prefill={writing.prefill}
          onClose={() => setWriting(null)}
          onSent={() => { if (writing.doneKey) void handleToggle(writing.doneKey, true) }}
        />
      )}
    </div>
  )
}
