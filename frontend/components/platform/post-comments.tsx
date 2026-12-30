"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, MessagesSquare, RefreshCw, Send, Sparkles, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { useAccounts } from "@/lib/accounts-context"
import { commentsApi, type PostComment, type SuggestedAnswers } from "@/lib/api/comments"
import type { Platform } from "@/lib/types"

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

// ─── One comment ──────────────────────────────────────────────────────────────

function CommentRow({ comment, onDone }: { comment: PostComment; onDone: () => void }) {
  const [text, setText] = useState("")
  const [suggested, setSuggested] = useState<SuggestedAnswers | null>(null)
  const [busy, setBusy] = useState<"suggest" | "send" | null>(null)
  const ref = { postId: comment.postId, commentId: comment.id }

  const suggest = async () => {
    setBusy("suggest")
    try {
      const { data } = await commentsApi.suggest(ref)
      setSuggested(data)
      setText(data.answers[0] ?? "")
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setBusy(null)
    }
  }

  const send = async () => {
    setBusy("send")
    try {
      await commentsApi.answer({ ...ref, text: text.trim() })
      toast.success("Answer posted")
      onDone()
    } catch (err) {
      toast.error(messageOf(err))
      setBusy(null)
    }
  }

  const others = suggested?.answers.filter((answer) => answer !== text) ?? []

  return (
    <li className="flex flex-col gap-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm wrap-anywhere"><span className="font-medium">@{comment.author}</span> {comment.text}</p>
        <p className="line-clamp-1 text-xs text-muted-foreground">
          On:{" "}
          {comment.postUrl
            ? <a href={comment.postUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{comment.postText}</a>
            : comment.postText}
        </p>
      </div>

      {suggested && !suggested.answers.length && (
        <p className="text-xs text-muted-foreground">This looks like spam or a tag, so it is best left alone. You can still write an answer.</p>
      )}
      {suggested && !suggested.known && (
        <p className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
          <TriangleAlert className="size-4 shrink-0" />
          Your Brand Voice and website do not say. Add the real answer before you send this.
        </p>
      )}

      <Textarea
        aria-label={`Your answer to ${comment.author}`}
        placeholder="Write an answer, or let AI suggest one"
        rows={2}
        maxLength={1000}
        value={text}
        disabled={busy !== null}
        onChange={(e) => setText(e.target.value)}
      />
      {others.map((answer) => (
        <Button key={answer} type="button" variant="outline" size="sm" className="h-auto justify-start py-2 text-left whitespace-normal" onClick={() => setText(answer)}>
          {answer}
        </Button>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy !== null} onClick={suggest}>
          {busy === "suggest" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Sparkles data-icon="inline-start" />}
          {suggested ? "Suggest again" : "Suggest an answer"}
        </Button>
        <Button size="sm" disabled={busy !== null || !text.trim()} onClick={send}>
          {busy === "send" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Send data-icon="inline-start" />}
          Post answer
        </Button>
      </div>
    </li>
  )
}

// ─── Comments waiting for an answer ───────────────────────────────────────────

/** Only for accounts connected by signing in. Nothing is posted until the user presses send. */
export function PostComments({ platform }: { platform: Platform }) {
  const { getAccount } = useAccounts()
  const { isDirect } = getAccount(platform)
  const [comments, setComments] = useState<PostComment[] | null>(null)
  const [problem, setProblem] = useState("")
  const [isLoading, setIsLoading] = useState(false)

  const load = useCallback(async () => {
    setIsLoading(true)
    try {
      setComments((await commentsApi.waiting(platform)).data.comments)
      setProblem("")
    } catch (err) {
      setProblem(messageOf(err))
    } finally {
      setIsLoading(false)
    }
  }, [platform])

  useEffect(() => {
    if (!isDirect) return
    // After the render, so the loading state is not set while the effect runs
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [isDirect, load])

  if (!isDirect) return null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Comments on your posts</CardTitle>
        <CardDescription>
          {comments?.length ? `${comments.length} waiting for an answer` : "Answer the people who talk to you"}
        </CardDescription>
        <CardAction>
          <Button size="sm" variant="ghost" disabled={isLoading} onClick={load}>
            <RefreshCw data-icon="inline-start" className={isLoading ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {problem ? (
          <p className="text-sm text-muted-foreground">{problem}</p>
        ) : !comments ? (
          <p className="text-sm text-muted-foreground">Loading comments</p>
        ) : comments.length ? (
          <ul className="flex flex-col gap-4">
            {comments.map((comment) => (
              <CommentRow key={comment.id} comment={comment} onDone={() => setComments((list) => list?.filter((c) => c.id !== comment.id) ?? null)} />
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-2 py-6 text-center text-muted-foreground">
            <MessagesSquare className="size-6" />
            <p className="text-sm">No comments waiting. New ones can take up to 10 minutes to show here.</p>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
