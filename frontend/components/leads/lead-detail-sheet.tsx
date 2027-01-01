"use client"

import { useEffect, useState } from "react"
import {
  ExternalLink, Loader2, RefreshCw, Check, X, Mail, Phone,
  Globe, MapPin, Users, Calendar, AlertTriangle, Sparkles,
} from "lucide-react"
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { LeadAnswer } from "@/components/leads/lead-answer"
import { leadsApi } from "@/lib/api/leads"
import { LEAD_STATUS_LABEL, type Lead, type LeadCampaign } from "@/lib/types"
import { cn } from "@/lib/utils"
import { toast } from "sonner"

const FIT_STYLE: Record<string, string> = {
  strong:      "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  moderate:    "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  weak:        "bg-muted text-muted-foreground",
  unqualified: "bg-destructive/10 text-destructive",
}

const formatCount = (n: number | null) =>
  n === null ? "Not known"
  : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M`
  : n >= 1_000   ? `${(n / 1_000).toFixed(1)}K`
  : String(n)

interface LeadDetailSheetProps {
  lead: Lead | null
  open: boolean
  onClose: () => void
  onUpdated: (lead: Lead) => void
  /** Used to warn when the campaign has no offer for the AI to pitch */
  campaign?: LeadCampaign | null
  onEditCampaign?: () => void
}

export function LeadDetailSheet({
  lead, open, onClose, onUpdated, campaign = null, onEditCampaign,
}: LeadDetailSheetProps) {
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState<null | "approve" | "skip" | "redraft" | "answer">(null)

  // Reset the editor whenever a different lead is opened
  useEffect(() => {
    if (lead) setMessage(lead.approvedMessage || lead.draftMessage || "")
  }, [lead])

  if (!lead) return null

  const isClosed = ["messaged", "replied", "opted_out"].includes(lead.status)

  const run = async (key: typeof busy, fn: () => Promise<Lead>) => {
    setBusy(key)
    try {
      const updated = await fn()
      onUpdated(updated)
      return updated
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong")
      return null
    } finally {
      setBusy(null)
    }
  }

  const handleApprove = async () => {
    const updated = await run("approve", () => leadsApi.approve(lead._id, message))
    if (updated) { toast.success("Approved, not sent yet. You send it yourself, under Send by hand."); onClose() }
  }

  const handleSkip = async () => {
    const updated = await run("skip", () => leadsApi.skip(lead._id))
    if (updated) { toast.success("Lead skipped"); onClose() }
  }

  const handleAnswer = async (saidNo: boolean) => {
    const updated = await run("answer", () => leadsApi.answered(lead._id, saidNo))
    if (updated) toast.success(saidNo ? "Saved. Nobody writes to them again." : "Saved. No follow-up will be written.")
  }

  const handleRedraft = async () => {
    const updated = await run("redraft", () => leadsApi.redraft(lead._id))
    if (updated) {
      setMessage(updated.draftMessage || "")
      toast.success("New draft ready")
    }
  }

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border p-4">
          {/* Room for the close button, which lies on top of this corner */}
          <div className="flex items-start gap-3 pr-8">
            <Avatar className="size-11">
              <AvatarImage src={lead.profilePicUrl} alt={lead.username} />
              <AvatarFallback>{lead.username.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <SheetTitle className="truncate text-base">{lead.fullName || lead.username}</SheetTitle>
              <SheetDescription className="truncate">@{lead.username}</SheetDescription>
            </div>
            <Button variant="ghost" size="icon-sm" asChild>
              <a href={lead.profileUrl} target="_blank" rel="noopener noreferrer" aria-label="Open on Instagram">
                <ExternalLink className="size-4" />
              </a>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <Badge variant="outline">{LEAD_STATUS_LABEL[lead.status]}</Badge>
            <Badge variant="secondary">Score {lead.score}</Badge>
            {lead.aiFit && (
              <Badge variant="ghost" className={cn("capitalize", FIT_STYLE[lead.aiFit])}>
                {lead.aiFit} fit
              </Badge>
            )}
            {!lead.hasWebsite && lead.enrichedVia !== "post" && (
              <Badge variant="ghost" className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                No website
              </Badge>
            )}
          </div>
        </SheetHeader>

        {/* Without min-h-0 it grows with its content, and the end cannot be reached */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="space-y-4 p-4">
            {/* ── Profile facts ─────────────────────────────────────────── */}
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { icon: Users, label: "Followers", value: formatCount(lead.followers) },
                { icon: Calendar, label: "Posts", value: formatCount(lead.postsCount) },
                {
                  icon: Globe,
                  label: "Website",
                  value: lead.hasWebsite ? "Yes" : lead.enrichedVia === "post" ? "Not known" : "None",
                },
              ].map((stat) => (
                <div key={stat.label} className="rounded-md border border-border p-2">
                  <stat.icon className="mx-auto size-3.5 text-muted-foreground" />
                  <p className="mt-1 text-sm font-medium">{stat.value}</p>
                  <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                </div>
              ))}
            </div>

            {lead.recentPosts && (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Latest posts</Label>
                <p className="line-clamp-6 whitespace-pre-wrap text-sm">{lead.recentPosts}</p>
              </div>
            )}

            {lead.bio && (
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Bio</Label>
                <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2 text-sm">{lead.bio}</p>
              </div>
            )}

            <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              {lead.category && <span className="flex items-center gap-1"><MapPin className="size-3" />{lead.category}</span>}
              {lead.contact?.email && <span className="flex items-center gap-1"><Mail className="size-3" />{lead.contact.email}</span>}
              {lead.contact?.phone && <span className="flex items-center gap-1"><Phone className="size-3" />{lead.contact.phone}</span>}
              {lead.discoveredVia?.query && <span>Found via {lead.discoveredVia.query}</span>}
            </div>

            {/* ── AI judgement ──────────────────────────────────────────── */}
            {lead.aiReasoning && (
              <div className="space-y-1 rounded-md border border-border p-3">
                <Label className="text-xs text-muted-foreground">Why this lead</Label>
                <p className="text-sm">{lead.aiReasoning}</p>
                {lead.aiAngle && (
                  <p className="pt-1 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Angle: </span>{lead.aiAngle}
                  </p>
                )}
              </div>
            )}

            {lead.scoreReasons?.length > 0 && (
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Score breakdown</Label>
                <div className="flex flex-wrap gap-1">
                  {lead.scoreReasons.map((r) => (
                    <Badge key={r} variant="outline" className="font-normal text-[11px]">{r}</Badge>
                  ))}
                </div>
              </div>
            )}

            <Separator />

            {/* ── Answer, if any ────────────────────────────────────────── */}
            {["replied", "opted_out"].includes(lead.status) && (
              <p className={cn(
                "flex items-center gap-1.5 rounded-md border p-3 text-sm",
                lead.status === "opted_out" ? "border-destructive/40 bg-destructive/5" : "border-emerald-500/40 bg-emerald-500/5"
              )}>
                {lead.status === "opted_out" && <AlertTriangle className="size-3.5 shrink-0 text-destructive" />}
                {lead.status === "opted_out" ? "They asked not to be contacted" : "They replied. Go on in the chat on Instagram."}
              </p>
            )}

            {/* ── Message editor ────────────────────────────────────────── */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="dm-message">
                  {isClosed ? "Message sent" : "Message to send"}
                </Label>
                <span className={cn(
                  "text-xs",
                  message.length > 400 ? "text-amber-600 dark:text-amber-500" : "text-muted-foreground"
                )}>
                  {message.length} chars
                </span>
              </div>
              <Textarea
                id="dm-message"
                rows={6}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={isClosed}
                placeholder={isClosed ? "" : "Write a message, or let AI draft one below."}
              />

              {/* The regenerate control used to be an unlabelled icon at the
                  bottom of the sheet, so there was no obvious way to draft. */}
              {!message.trim() && !isClosed && (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={handleRedraft}
                  disabled={busy !== null}
                >
                  {busy === "redraft"
                    ? <Loader2 className="size-3.5 animate-spin" />
                    : <Sparkles className="size-3.5" />}
                  Write this message with AI
                </Button>
              )}

              {/* An empty offer makes the AI write a vague curiosity question
                  instead of a pitch, and that is not obvious from the output. */}
              {campaign && !campaign.offer?.what?.trim() && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-500" />
                  <div className="space-y-1 text-xs">
                    <p className="text-muted-foreground">
                      This campaign has no offer set, so the AI has nothing to pitch and will
                      write a generic question instead of a sales message.
                    </p>
                    {onEditCampaign && (
                      <Button variant="link" size="xs" className="h-auto p-0" onClick={onEditCampaign}>
                        Add your offer to this campaign
                      </Button>
                    )}
                  </div>
                </div>
              )}
              {message.length > 400 && !isClosed && (
                <p className="text-xs text-amber-600 dark:text-amber-500">
                  Over 400 characters. Short DMs get read, long ones get deleted.
                </p>
              )}
            </div>

            {lead.skipReason && (
              <p className="text-xs text-muted-foreground">Skipped: {lead.skipReason}</p>
            )}
          </div>
        </ScrollArea>

        {/* ── What came back. Also while a follow-up waits ─────────────── */}
        {(["messaged", "replied"].includes(lead.status) || (!isClosed && Boolean(lead.touches))) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border p-4">
            <LeadAnswer username={lead.username} hasReplied={lead.status === "replied"} isOff={busy !== null} onAnswer={handleAnswer} />
          </div>
        )}

        {/* ── Actions ─────────────────────────────────────────────────── */}
        {!isClosed && (
          <div className="border-t border-border p-4">
            <div className="flex flex-wrap gap-2">
              <Button onClick={handleApprove} disabled={!message.trim() || busy !== null} className="flex-1">
                {busy === "approve" ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
                Approve
              </Button>
              <Button variant="outline" size="icon" onClick={handleRedraft} disabled={busy !== null}
                title="Rewrite this message with AI" aria-label="Rewrite this message with AI">
                {busy === "redraft" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" onClick={handleSkip} disabled={busy !== null}
                aria-label="Skip this lead">
                {busy === "skip" ? <Loader2 className="size-3.5 animate-spin" /> : <X className="size-3.5" />}
              </Button>
            </div>
            <p className="pt-2 text-[11px] text-muted-foreground">
              {campaign?.messageSettings?.commentFirst === false
                ? "Approving sends nothing. Your message then waits for you under Send by hand on the leads page."
                : "Approving sends nothing. Leave a comment first, under Comment first on the leads page. From the next day on, your message waits for you under Send by hand."}
            </p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
