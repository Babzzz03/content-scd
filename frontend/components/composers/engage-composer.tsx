"use client"

import { useState } from "react"
import {
  Heart,
  Sparkles,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  MessageSquare,
  Lightbulb,
  HelpCircle,
  TrendingUp,
  Search,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { generateEngagements } from "@/lib/ai-mock"
import { OutreachFinder, outreachSummary } from "@/components/platform/outreach-helper"
import type {
  Platform,
  ContentTone,
  GeneratedEngagement,
} from "@/lib/types"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const TONES: { value: ContentTone; label: string }[] = [
  { value: "professional", label: "Professional" },
  { value: "casual", label: "Casual" },
  { value: "bold", label: "Bold" },
  { value: "inspirational", label: "Inspirational" },
]

const ENGAGEMENT_TYPES = [
  {
    value: "comment" as const,
    label: "Comment",
    description: "A thoughtful comment on a post",
    icon: MessageSquare,
  },
  {
    value: "conversation-starter" as const,
    label: "Conversation Starter",
    description: "A post to spark discussion",
    icon: TrendingUp,
  },
  {
    value: "question" as const,
    label: "Question",
    description: "An engaging question to your audience",
    icon: HelpCircle,
  },
  {
    value: "insight" as const,
    label: "Insight",
    description: "A valuable observation or take",
    icon: Lightbulb,
  },
]

type EngagementType = "comment" | "conversation-starter" | "question" | "insight"

interface EngageComposerProps {
  platform: Platform
  open: boolean
  onClose: () => void
}

export function EngageComposer({ platform, open, onClose }: EngageComposerProps) {
  // Generate tab
  const [topic, setTopic] = useState("")
  const [tone, setTone] = useState<ContentTone>("professional")
  const [engagementType, setEngagementType] = useState<EngagementType>("comment")
  const [engagements, setEngagements] = useState<GeneratedEngagement[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // PostFlow finds and writes, the customer presses the button. Robots that comment get
  // accounts banned. LinkedIn has no search we can read, so there a post is pasted in
  const canFindPosts = platform !== "linkedin"

  const TYPE_ICON_MAP: Record<string, React.ElementType> = {
    comment: MessageSquare,
    "conversation-starter": TrendingUp,
    question: HelpCircle,
    insight: Lightbulb,
  }

  // ── Generate tab ────────────────────────────────────────────────────────────
  const handleGenerate = async () => {
    if (!topic.trim()) return
    setIsGenerating(true)
    try {
      const results = await generateEngagements({
        platform,
        topic,
        tone,
        engagementType,
        count: 4,
      })
      setEngagements(results)
      toast.success("Engagement content generated!")
    } catch {
      toast.error("Generation failed. Please try again.")
    } finally {
      setIsGenerating(false)
    }
  }

  const handleCopy = (item: GeneratedEngagement) => {
    navigator.clipboard.writeText(item.text)
    setCopiedId(item.id)
    toast.success("Copied to clipboard")
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleUse = (item: GeneratedEngagement) => {
    navigator.clipboard.writeText(item.text)
    toast.success("Engagement text copied!", { description: "Ready to paste where needed" })
  }

  const handleClose = () => {
    setTopic("")
    setEngagements([])
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="max-w-lg sm:max-w-xl lg:max-w-2xl max-h-[85vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-5 pb-4 border-b shrink-0">
          <div className="flex items-center gap-2">
            <Heart className="size-4 text-rose-500" />
            <DialogTitle className="text-base">Engage & Comment</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            AI-generated comments, questions, and engagement prompts
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="generate" className="flex-1 flex flex-col overflow-hidden">
          {canFindPosts && (
            <TabsList className="mx-6 mt-4 shrink-0 w-auto self-start">
              <TabsTrigger value="generate" className="text-xs">
                Generate
              </TabsTrigger>
              <TabsTrigger value="find" className="text-xs">
                <Search data-icon="inline-start" /> Find posts
              </TabsTrigger>
            </TabsList>
          )}

          {/* ── Generate Tab ── */}
          <TabsContent
            value="generate"
            className="flex-1 overflow-y-auto px-6 py-5 space-y-4 mt-0"
          >
            <div className="space-y-2">
              <Label htmlFor="engage-topic">
                Topic or niche <span className="text-destructive">*</span>
              </Label>
              <Input
                id="engage-topic"
                placeholder="e.g. SaaS growth, fitness coaching, personal finance…"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label>Engagement type</Label>
              <div className="grid grid-cols-2 gap-2">
                {ENGAGEMENT_TYPES.map((type) => {
                  const TypeIcon = type.icon
                  const isSelected = engagementType === type.value
                  return (
                    <button
                      key={type.value}
                      onClick={() => setEngagementType(type.value)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-lg border-2 p-3 text-left transition-all",
                        isSelected
                          ? "border-primary bg-primary/5"
                          : "border-border bg-background hover:bg-accent"
                      )}
                    >
                      <TypeIcon
                        className={cn(
                          "size-4 mt-0.5 shrink-0",
                          isSelected ? "text-primary" : "text-muted-foreground"
                        )}
                      />
                      <div>
                        <p className="text-xs font-medium leading-none">{type.label}</p>
                        <p className="text-[10px] text-muted-foreground mt-1 leading-snug">
                          {type.description}
                        </p>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Tone</Label>
              <div className="flex flex-wrap gap-2">
                {TONES.map((t) => (
                  <button
                    key={t.value}
                    onClick={() => setTone(t.value)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      tone === t.value
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-accent"
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              className="w-full"
              onClick={handleGenerate}
              disabled={!topic.trim() || isGenerating}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="size-3.5 mr-2 animate-spin" />
                  Generating…
                </>
              ) : (
                <>
                  <Sparkles data-icon="inline-start" />
                  Generate Engagement
                </>
              )}
            </Button>

            {engagements.length > 0 && (
              <>
                <Separator />
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                      {engagements.length} results
                    </Label>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-xs gap-1"
                      onClick={handleGenerate}
                      disabled={isGenerating}
                    >
                      <RefreshCw className="size-3" />
                      Regenerate
                    </Button>
                  </div>
                  <ScrollArea className="max-h-64">
                    <div className="space-y-3">
                      {engagements.map((item) => {
                        const ItemIcon = TYPE_ICON_MAP[item.type] || MessageSquare
                        return (
                          <div key={item.id} className="rounded-xl border bg-card p-4 space-y-3">
                            <div className="flex items-center gap-1.5">
                              <ItemIcon className="size-3.5 text-muted-foreground" />
                              <Badge variant="outline" className="text-[10px] py-0 h-4 px-1.5">
                                {item.type}
                              </Badge>
                            </div>
                            <p className="text-sm leading-relaxed">{item.text}</p>
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground">
                                {item.characterCount} chars
                              </span>
                              <div className="flex gap-1.5">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-7"
                                  onClick={() => handleCopy(item)}
                                >
                                  {copiedId === item.id ? (
                                    <Check className="size-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="size-3.5" />
                                  )}
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-7 text-xs"
                                  onClick={() => handleUse(item)}
                                >
                                  Use this
                                </Button>
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </ScrollArea>
                </div>
              </>
            )}
          </TabsContent>

          {/* ── Find posts Tab ── */}
          {canFindPosts && (
            <TabsContent value="find" className="mt-0 flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5">
              <p className="text-xs text-muted-foreground">{outreachSummary(platform)}</p>
              <OutreachFinder platform={platform} />
            </TabsContent>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
