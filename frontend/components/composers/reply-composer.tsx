"use client"

import { useState } from "react"
import {
  MessageCircleReply,
  Sparkles,
  Loader2,
  Copy,
  Check,
  RefreshCw,
  Plus,
  X,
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
import { Textarea } from "@/components/ui/textarea"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { generateReplies } from "@/lib/ai-mock"
import { useBrandVoice as useSavedBrandVoice } from "@/hooks/use-brand-voice"
import { OutreachFinder, outreachSummary } from "@/components/platform/outreach-helper"
import type {
  Platform,
  ContentTone,
  GeneratedReply,
} from "@/lib/types"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const TONES: { value: ContentTone; label: string }[] = [
  { value: "professional", label: "Professional" },
  { value: "casual", label: "Casual" },
  { value: "humorous", label: "Humorous" },
  { value: "educational", label: "Educational" },
  { value: "bold", label: "Bold" },
]

interface ReplyComposerProps {
  platform: Platform
  open: boolean
  onClose: () => void
}

export function ReplyComposer({ platform, open, onClose }: ReplyComposerProps) {
  // Generate tab
  const [originalPost, setOriginalPost] = useState("")
  const [authorHandle, setAuthorHandle] = useState("")
  const [topComments, setTopComments] = useState<string[]>([])
  const [commentInput, setCommentInput] = useState("")
  const [tone, setTone] = useState<ContentTone>("professional")
  const [wantsBrandVoice, setWantsBrandVoice] = useState(true)
  const [replies, setReplies] = useState<GeneratedReply[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // PostFlow finds and writes, the customer presses the button. Robots that comment get
  // accounts banned. LinkedIn has no search we can read, so there a post is pasted in
  const canFindPosts = platform !== "linkedin"
  const { hasBrandVoice, isLoading: isBrandVoiceLoading } = useSavedBrandVoice()

  // Off only when there is none. It is still loading at first, and switching off then
  // made everything ignore the brand
  const canUseBrandVoice = hasBrandVoice || isBrandVoiceLoading
  const useBrandVoice = wantsBrandVoice && canUseBrandVoice

  // ── Generate tab ────────────────────────────────────────────────────────────
  const handleGenerate = async () => {
    if (!originalPost.trim()) return
    setIsGenerating(true)
    try {
      const results = await generateReplies({
        platform,
        originalPost,
        authorHandle,
        tone,
        useBrandVoice,
        replyCount: 3,
        topComments: topComments.filter(Boolean),
      })
      setReplies(results)
      toast.success("Replies generated!")
    } catch {
      toast.error("Generation failed. Please try again.")
    } finally {
      setIsGenerating(false)
    }
  }

  const handleCopy = (reply: GeneratedReply) => {
    navigator.clipboard.writeText(reply.text)
    setCopiedId(reply.id)
    toast.success("Copied to clipboard")
    setTimeout(() => setCopiedId(null), 2000)
  }

  const handleUseReply = (reply: GeneratedReply) => {
    navigator.clipboard.writeText(reply.text)
    toast.success("Reply ready to post!", { description: "Copied and ready to paste" })
  }

  const handleClose = () => {
    setOriginalPost("")
    setAuthorHandle("")
    setReplies([])
    onClose()
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
      <DialogContent className="max-w-lg sm:max-w-xl lg:max-w-2xl max-h-[85vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-5 pb-4 border-b shrink-0">
          <div className="flex items-center gap-2">
            <MessageCircleReply className="size-4 text-emerald-600" />
            <DialogTitle className="text-base">Reply Composer</DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Generate smart, on-brand replies with AI
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="generate" className="flex-1 flex flex-col overflow-hidden">
          {canFindPosts && (
            <TabsList className="mx-6 mt-4 shrink-0 w-auto self-start">
              <TabsTrigger value="generate" className="text-xs">
                Generate Replies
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
              <Label htmlFor="original-post">
                Post to reply to <span className="text-destructive">*</span>
              </Label>
              <Textarea
                id="original-post"
                placeholder="Paste the original post content here…"
                rows={4}
                value={originalPost}
                onChange={(e) => setOriginalPost(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="author-handle">
                Author handle{" "}
                <span className="text-muted-foreground text-xs">(optional)</span>
              </Label>
              <Input
                id="author-handle"
                placeholder="@username"
                value={authorHandle}
                onChange={(e) => setAuthorHandle(e.target.value)}
              />
            </div>

            {/* Top comments — helps AI avoid repeating what's already been said */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>
                  Top comments{" "}
                  <span className="text-muted-foreground text-xs">(optional but recommended)</span>
                </Label>
                {topComments.length > 0 && (
                  <button
                    onClick={() => setTopComments([])}
                    className="text-[11px] text-muted-foreground hover:text-destructive transition-colors"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                Paste the most-liked comments on this post so the AI generates a fresh angle instead of repeating what's already been said.
              </p>
              <div className="flex gap-2">
                <Input
                  placeholder="Paste a top comment…"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && commentInput.trim()) {
                      e.preventDefault()
                      setTopComments((prev) => [...prev, commentInput.trim()])
                      setCommentInput("")
                    }
                  }}
                  className="text-sm"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="shrink-0"
                  disabled={!commentInput.trim()}
                  onClick={() => {
                    if (!commentInput.trim()) return
                    setTopComments((prev) => [...prev, commentInput.trim()])
                    setCommentInput("")
                  }}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
              {topComments.length > 0 && (
                <div className="space-y-1.5">
                  {topComments.map((c, i) => (
                    <div key={i} className="flex items-start gap-2 rounded-md border bg-muted/40 px-3 py-2">
                      <p className="flex-1 text-xs text-foreground line-clamp-2">{c}</p>
                      <button
                        onClick={() => setTopComments((prev) => prev.filter((_, idx) => idx !== i))}
                        className="shrink-0 text-muted-foreground hover:text-destructive transition-colors mt-0.5"
                      >
                        <X className="size-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Reply tone</Label>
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

            <div className="flex items-center justify-between rounded-lg border bg-muted/50 px-4 py-3">
              <p className="text-sm">Use Brand Voice</p>
              <Switch checked={useBrandVoice} onCheckedChange={setWantsBrandVoice} disabled={!hasBrandVoice} />
            </div>

            <Button
              className="w-full"
              onClick={handleGenerate}
              disabled={!originalPost.trim() || isGenerating}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="size-3.5 mr-2 animate-spin" />
                  Generating replies…
                </>
              ) : (
                <>
                  <Sparkles data-icon="inline-start" />
                  Generate Replies
                </>
              )}
            </Button>

            {replies.length > 0 && (
              <>
                <Separator />
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs text-muted-foreground uppercase tracking-wide">
                      {replies.length} generated replies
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
                      {replies.map((reply) => (
                        <div key={reply.id} className="rounded-xl border bg-card p-4 space-y-3">
                          <p className="text-sm leading-relaxed">{reply.text}</p>
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="text-xs">
                                {reply.tone}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {reply.characterCount} chars
                              </span>
                            </div>
                            <div className="flex gap-1.5">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-7"
                                onClick={() => handleCopy(reply)}
                              >
                                {copiedId === reply.id ? (
                                  <Check className="size-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="size-3.5" />
                                )}
                              </Button>
                              <Button
                                size="sm"
                                className="h-7 text-xs"
                                onClick={() => handleUseReply(reply)}
                              >
                                Use this
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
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
