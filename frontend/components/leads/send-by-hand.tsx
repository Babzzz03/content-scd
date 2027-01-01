"use client"

import { useCallback, useEffect, useState } from "react"
import { Copy, ExternalLink, Undo2, User } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { LeadAnswer } from "@/components/leads/lead-answer"
import { leadsApi, type MessagePerson, type MessagesToday } from "@/lib/api/leads"
import { copyAndOpen } from "@/lib/copy-and-open"

/** Instagram takes no longer messages */
const MAX_LENGTH = 1000

const messagesOf = (n: number) => `${n} approved ${n === 1 ? "message" : "messages"}`

interface SendByHandProps {
  campaignId: string
  isPaused: boolean
  /** Changes when leads were found, approved, skipped or commented on */
  version: number
  /** A message was counted, taken back or answered */
  onChange: () => void
}

/**
 * The approved messages that may go out today. The user sends them: PostFlow copies
 * the words, opens the chat and keeps count. Mount it with a key per campaign.
 */
export function SendByHand({ campaignId, isPaused, version, onChange }: SendByHandProps) {
  const [data, setData] = useState<MessagesToday | null>(null)
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [isBusy, setIsBusy] = useState(false)

  const load = useCallback(async () => setData(await leadsApi.messagesToday(campaignId)), [campaignId])

  useEffect(() => {
    // The notice at the top already says when the server is away
    const timer = setTimeout(() => load().catch(() => {}))
    return () => clearTimeout(timer)
  }, [load, version])

  const act = async (run: () => Promise<unknown>) => {
    setIsBusy(true)
    try {
      await run()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.", { duration: 10_000 })
    } finally {
      // Also after a refusal: somebody may have been skipped
      await load().catch(() => {})
      setIsBusy(false)
      onChange()
    }
  }

  const handleCopy = (person: MessagePerson, text: string) => act(async () => {
    await copyAndOpen(text, person.chatUrl, () => leadsApi.messageCopied(person._id, text))
    setTexts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== person._id)))
    toast.success("Copied", { description: "Paste it in the chat and press Send. Not sent after all? Press I did not send it." })
  })

  if (!data || (!data.ready && !data.notYet && !data.sent.length)) return null
  const { today, people, ready, notYet, sent, username } = data
  const later = ready - people.length

  return (
    <Card>
      <CardHeader>
        <CardTitle>Send by hand</CardTitle>
        <CardDescription>
          You send every message yourself, and nothing is sent for you. Change a few words in each one, and take a few
          minutes between two people.{" "}
          {username ? `${today.sent} of ${today.cap} messages today from @${username}.` : "Connect your Instagram account in Settings first."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {people.map((person) => {
          const text = texts[person._id] ?? person.message
          return (
            <div key={person._id} className="flex flex-col gap-2 rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="truncate font-medium">{person.fullName || person.username}</span>
                <span className="truncate text-muted-foreground">@{person.username}</span>
                {person.isFollowUp && <Badge variant="secondary">Follow-up</Badge>}
              </div>
              {person.isFollowUp && <p className="text-muted-foreground">Look in the chat first. If they have answered, press They replied instead.</p>}
              <Textarea
                aria-label={`Your message for @${person.username}`}
                maxLength={MAX_LENGTH}
                value={text}
                onChange={(e) => setTexts((prev) => ({ ...prev, [person._id]: e.target.value }))}
              />
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={isBusy || isPaused || !text.trim()} onClick={() => handleCopy(person, text.trim())}>
                  <Copy data-icon="inline-start" /> Copy and open chat
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={person.profileUrl} target="_blank" rel="noreferrer"><User data-icon="inline-start" /> Their page</a>
                </Button>
                {person.isFollowUp && (
                  <LeadAnswer username={person.username} isOff={isBusy} onAnswer={(saidNo) => act(() => leadsApi.answered(person._id, saidNo))} />
                )}
              </div>
            </div>
          )
        })}

        {isPaused && people.length > 0 && <p className="text-muted-foreground">This campaign is paused. Press Resume to go on.</p>}
        {username && later > 0 && (
          <p className="text-muted-foreground">
            {today.left ? `${messagesOf(later)} more, for another day.` : `That is enough for today. ${messagesOf(later)} can go out tomorrow.`}
          </p>
        )}
        {notYet > 0 && (
          <p className="text-muted-foreground">
            {messagesOf(notYet)} {notYet === 1 ? "waits" : "wait"} for a comment, or for the day after it. See Comment first.
          </p>
        )}

        {sent.map((person) => (
          <div key={person._id} className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="min-w-0 flex-1 basis-60">
              <div className="truncate font-medium">@{person.username}</div>
              <div className="text-muted-foreground">Counted as sent</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" asChild>
                <a href={person.chatUrl} target="_blank" rel="noreferrer"><ExternalLink data-icon="inline-start" /> Open chat</a>
              </Button>
              <LeadAnswer username={person.username} isOff={isBusy} onAnswer={(saidNo) => act(() => leadsApi.answered(person._id, saidNo))} />
              <Button size="sm" variant="ghost" disabled={isBusy} onClick={() => act(() => leadsApi.undoMessage(person._id))}>
                <Undo2 data-icon="inline-start" /> I did not send it
              </Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
