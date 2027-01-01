"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ClipboardCheck, Clock, Copy, ExternalLink, RefreshCw, SkipForward, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { leadsApi, type CommentPerson, type FirstComments, type WaitingPerson } from "@/lib/api/leads"

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

const timeOf = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

interface CommentFirstProps {
  campaignId: string
  /** Changes when leads were found, approved, skipped or messaged */
  version: number
  /** Somebody may be messaged now, or no longer */
  onChange: () => void
}

/**
 * A comment the day before the message, so the sender is not a stranger. PostFlow
 * writes it and the user posts it. Mount it with a key per campaign.
 */
export function CommentFirst({ campaignId, version, onChange }: CommentFirstProps) {
  const [data, setData] = useState<FirstComments | null>(null)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [writing, setWriting] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // Each person is written for once by itself, also when this page loads again meanwhile
  const asked = useRef(new Set<string>())

  const load = useCallback(async () => setData(await leadsApi.firstComments(campaignId)), [campaignId])

  useEffect(() => {
    // The notice at the top already says when the server is away
    const timer = setTimeout(() => load().catch(() => {}))
    return () => clearTimeout(timer)
  }, [load, version])

  const write = useCallback(async (id: string) => {
    asked.current.add(id)
    setWriting(id)
    try {
      const fresh = await leadsApi.writeFirstComment(id)
      setData((prev) => prev && { ...prev, people: prev.people.map((p) => (p._id === id ? fresh : p)) })
      setTexts((prev) => ({ ...prev, [id]: fresh.comment }))
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setWriting(null)
    }
  }, [])

  // One after the other, so each one can sound different from the last
  const next = writing ? undefined : data?.people.find((p) => !p.isWritten && !asked.current.has(p._id))?._id
  useEffect(() => {
    if (!next) return
    const timer = setTimeout(() => write(next))
    return () => clearTimeout(timer)
  }, [next, write])

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id)
    try {
      await run()
      await load()
      onChange()
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(null)
    }
  }

  const handleCopy = (person: CommentPerson, text: string) => act(person._id, async () => {
    // Copied before the tab opens: the new tab takes the focus, and Chrome only copies with it
    const isCopied = await navigator.clipboard.writeText(text).then(() => true, () => false)
    if (!isCopied) throw new Error("Your browser did not let us copy the comment. Please try again.")
    // Opened before the server is asked, or the browser blocks the new tab
    const tab = window.open("about:blank", "_blank")
    try {
      await leadsApi.firstCommentDone(person._id, text)
    } catch (err) {
      tab?.close()
      throw err
    }
    if (tab) {
      tab.opener = null
      tab.location.href = person.postUrl ?? person.profileUrl
    }
    toast.success("Copied", { description: "Paste it under the post. Following them as well helps." })
  })

  if (!data?.isOn || (!data.people.length && !data.waiting.length)) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle>Comment first</CardTitle>
        <CardDescription>
          Messages from strangers often land in a hidden folder. Leave a real comment today, and PostFlow can send your
          message from the next day on. {data.left} more comments today.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {data.people.map((person) => {
          const text = texts[person._id] ?? person.comment
          const isWriting = writing === person._id
          const isOff = busy !== null || isWriting
          return (
            <div key={person._id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate font-medium">{person.fullName || person.username}</span>
                <span className="truncate text-muted-foreground">@{person.username}</span>
                {person.isApproved && <Badge variant="secondary">Message approved</Badge>}
              </div>
              {person.postText && (
                <p className="line-clamp-3 whitespace-pre-line text-muted-foreground">
                  {!person.postUrl && <span className="text-foreground">Find the post that begins with: </span>}
                  {person.postText}
                </p>
              )}
              {isWriting ? (
                <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Writing a comment</p>
              ) : (
                <>
                  {person.isWritten && !person.comment && (
                    <p className="text-muted-foreground">The AI found nothing good to say here. Write your own words, or leave the comment out.</p>
                  )}
                  <Textarea
                    aria-label={`Your comment for @${person.username}`}
                    placeholder="Say something real about the post"
                    value={text}
                    onChange={(e) => setTexts((prev) => ({ ...prev, [person._id]: e.target.value }))}
                  />
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={isOff || !text.trim()} onClick={() => handleCopy(person, text.trim())}>
                  <Copy data-icon="inline-start" /> {person.postUrl ? "Copy and open the post" : "Copy and open their page"}
                </Button>
                <Button size="sm" variant="ghost" disabled={isOff} onClick={() => write(person._id)}>
                  <RefreshCw data-icon="inline-start" /> Another one
                </Button>
                <Button size="sm" variant="ghost" disabled={isOff} onClick={() => act(person._id, () => leadsApi.skipFirstComment(person._id))}>
                  <SkipForward data-icon="inline-start" /> Message without a comment
                </Button>
              </div>
            </div>
          )
        })}

        {data.waiting.map((person) => <Waiting key={person._id} person={person} isOff={busy !== null} onUndo={() => act(person._id, () => leadsApi.undoFirstComment(person._id))} />)}
      </CardContent>
    </Card>
  )
}

function Waiting({ person, isOff, onUndo }: { person: WaitingPerson; isOff: boolean; onUndo: () => void }) {
  const isReady = new Date(person.readyAt) <= new Date()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-60 items-start gap-2">
        {isReady ? <ClipboardCheck className="mt-0.5 size-4 shrink-0" /> : <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
        <div className="min-w-0">
          <div className="truncate font-medium">@{person.username}</div>
          <div className="text-muted-foreground">
            {isReady ? "Ready for your message" : `Commented. Your message can go out from ${timeOf(person.readyAt)}`}
            {!person.isApproved && ". Approve it first"}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" asChild>
          <a href={person.postUrl ?? person.profileUrl} target="_blank" rel="noreferrer"><ExternalLink data-icon="inline-start" /> Open</a>
        </Button>
        <Button size="sm" variant="ghost" disabled={isOff} onClick={onUndo}><Undo2 data-icon="inline-start" /> I did not post it</Button>
      </div>
    </div>
  )
}
