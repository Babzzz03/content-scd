"use client"

import { useEffect, useId, useState } from "react"
import { ClipboardCheck, Copy, ExternalLink, Loader2, MessageCircleReply, RefreshCw, Search, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { Textarea } from "@/components/ui/textarea"
import { brandVoiceApi } from "@/lib/api/brand-voice"
import { commentsApi } from "@/lib/api/comments"
import { canExtensionReadPosts, readPosts, type FoundPost } from "@/lib/extension"
import type { Platform } from "@/lib/types"

/** Written at once. The others are written when the user asks for them */
const WRITTEN_AHEAD = 3

interface Item extends FoundPost {
  comment: string
  state: "waiting" | "writing" | "ready" | "copied"
  /** AI looked at it and would rather say nothing */
  isBetterLeft?: boolean
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

/** X opens a reply with the words already in it. The others have no such address */
const replyLink = (platform: Platform, url: string, text: string) => {
  const id = platform === "x" && url.match(/\/status\/(\d+)/)?.[1]
  return id ? `https://x.com/intent/post?in_reply_to=${id}&text=${encodeURIComponent(text)}` : url
}

/**
 * Comments under other people's posts, with as little risk for the account as
 * possible: PostFlow finds the posts and writes the words, and the user sends them.
 */
export function OutreachHelper({ platform }: { platform: Platform }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Comment on other people&apos;s posts</CardTitle>
        <CardDescription>{outreachSummary(platform)}</CardDescription>
      </CardHeader>
      <CardContent><OutreachFinder platform={platform} /></CardContent>
    </Card>
  )
}

export const outreachSummary = (platform: Platform) =>
  `PostFlow finds fresh posts and writes a comment for each. ${platform === "x" ? "It opens on X with the words filled in, and you press Reply." : "You paste it yourself."} That is the safe way for your account.`

/** The same without a card around it, for use inside a window. */
export function OutreachFinder({ platform }: { platform: Platform }) {
  const label = PLATFORM_LABELS[platform]
  const fieldId = useId()
  const isFilledIn = platform === "x"
  const [canRead, setCanRead] = useState<boolean | null>(null)
  const [topic, setTopic] = useState("")
  const [items, setItems] = useState<Item[] | null>(null)
  const [left, setLeft] = useState<number | null>(null)
  const [isSearching, setIsSearching] = useState(false)

  useEffect(() => {
    canExtensionReadPosts().then(setCanRead)
    brandVoiceApi.get()
      .then((brand) => setTopic((typed) => typed || brand?.industry || ""))
      .catch(() => { /* they can type a topic */ })
  }, [])

  const update = (url: string, change: Partial<Item>) =>
    setItems((prev) => prev?.map((item) => (item.url === url ? { ...item, ...change } : item)) ?? prev)

  const write = async (item: FoundPost) => {
    update(item.url, { state: "writing" })
    try {
      const { data } = await commentsApi.write(platform, item.text)
      update(item.url, { state: "ready", comment: data.comment, isBetterLeft: !data.comment })
    } catch (err) {
      update(item.url, { state: "waiting" })
      toast.error(messageOf(err))
    }
  }

  const handleSearch = async () => {
    setIsSearching(true)
    try {
      const { data: plan } = await commentsApi.planSearch(platform, topic)
      const seen = await readPosts(platform, label, plan.searches)
      const { data } = await commentsApi.choose(platform, seen)
      setLeft(plan.left)
      setItems(data.posts.map((post) => ({ ...post, comment: "", state: "waiting" })))
      setIsSearching(false)
      // One after the other, so each one can sound different from the last
      for (const post of data.posts.slice(0, WRITTEN_AHEAD)) await write(post)
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setIsSearching(false)
    }
  }

  const handleCopy = async (item: Item) => {
    const text = item.comment.trim()
    // Copied before the tab opens. The new tab takes the focus, and without it Chrome
    // never finishes copying. On X the words travel in the link, so a failure is fine
    const isCopied = await navigator.clipboard.writeText(text).then(() => true, () => false)
    if (!isCopied && !isFilledIn) {
      toast.error("Your browser did not let us copy the comment. Please try again.")
      return
    }
    // Opened before the server is asked, or the browser blocks the new tab
    const tab = window.open("about:blank", "_blank")
    try {
      const { data } = await commentsApi.claim(platform, item.url, text)
      setLeft(data.left)
      update(item.url, { state: "copied" })
      if (tab) {
        tab.opener = null
        tab.location.href = replyLink(platform, item.url, text)
      }
      if (isFilledIn) toast.success("Opened on X", { description: "Your words are filled in. Read them once more, then press Reply there." })
      else toast.success("Copied", { description: "Paste it under the post, and change anything you like first." })
    } catch (err) {
      tab?.close()
      toast.error(messageOf(err))
    }
  }

  const handleUndo = async (item: Item) => {
    try {
      const { data } = await commentsApi.release(platform, item.url)
      setLeft(data.left)
      update(item.url, { state: "ready" })
    } catch (err) {
      toast.error(messageOf(err))
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => { e.preventDefault(); void handleSearch() }}
      >
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Label htmlFor={fieldId}>Posts about</Label>
          <Input
            id={fieldId}
            placeholder="For example: small business in Lagos"
            value={topic}
            maxLength={80}
            onChange={(e) => setTopic(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={!canRead || isSearching || !topic.trim()}>
          {isSearching ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Search data-icon="inline-start" />}
          {isSearching ? "Looking" : "Find posts"}
        </Button>
      </form>
      {canRead === false && (
        <p className="text-xs text-muted-foreground">
          Finding posts needs Chrome on your computer, with the newest PostFlow extension.
        </p>
      )}
      {left !== null && (
        <p className="text-xs text-muted-foreground">{left} more comments today. The limit keeps your account safe.</p>
      )}
      {items?.length === 0 && (
        <p className="text-sm text-muted-foreground">No fresh posts found. Try other words.</p>
      )}

      {items?.map((item) => (
        <div key={item.url} className="flex flex-col gap-2 rounded-lg border p-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">@{item.author}</span>
            {item.postedAt && new Date(item.postedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
            {item.likes > 0 && <Badge variant="secondary">{item.likes.toLocaleString()} likes</Badge>}
          </div>
          <p className="line-clamp-3 text-sm whitespace-pre-line">{item.text}</p>

          {item.state === "waiting" && (
            <Button size="sm" variant="outline" className="self-start" onClick={() => write(item)}>Write a comment</Button>
          )}
          {item.state === "writing" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Writing
            </p>
          )}
          {(item.state === "ready" || item.state === "copied") && (
            <>
              {item.isBetterLeft && (
                <p className="text-xs text-muted-foreground">This one is better left alone, or say something in your own words.</p>
              )}
              <Textarea
                aria-label={`Your comment for @${item.author}`}
                value={item.comment}
                disabled={item.state === "copied"}
                onChange={(e) => update(item.url, { comment: e.target.value })}
              />
              <div className="flex flex-wrap items-center gap-2">
                {item.state === "copied" ? (
                  <>
                    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <ClipboardCheck className="size-4" /> {isFilledIn ? "Opened, now press Reply on X" : "Copied, now paste it there"}
                    </span>
                    <Button size="sm" variant="outline" asChild>
                      <a href={replyLink(platform, item.url, item.comment.trim())} target="_blank" rel="noreferrer">
                        <ExternalLink data-icon="inline-start" /> Open again
                      </a>
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => handleUndo(item)}>
                      <Undo2 data-icon="inline-start" /> I did not post it
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" disabled={!item.comment.trim() || left === 0} onClick={() => handleCopy(item)}>
                      {isFilledIn ? <MessageCircleReply data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                      {isFilledIn ? "Reply on X" : "Copy and open the post"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => write(item)}>
                      <RefreshCw data-icon="inline-start" /> Another one
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  )
}
