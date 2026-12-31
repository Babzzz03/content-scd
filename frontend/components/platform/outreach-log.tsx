"use client"

import { useCallback, useEffect, useState } from "react"
import { ExternalLink, RefreshCw, TriangleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { postsApi, type Outreach } from "@/lib/api/posts"

const LABELS = { x: "X", instagram: "Instagram" }

interface OutreachLogProps {
  platform: "x" | "instagram"
  /** Loads again when this changes, such as after a run was started */
  refreshKey?: unknown
}

/** What was said in the user's name, so they can check it and delete what they dislike. */
export function OutreachLog({ platform, refreshKey }: OutreachLogProps) {
  const [log, setLog] = useState<Outreach | null>(null)
  const [problem, setProblem] = useState("")
  const [isLoading, setIsLoading] = useState(false)
  const label = LABELS[platform]

  const load = useCallback(async () => {
    setIsLoading(true)
    try {
      setLog((await postsApi.outreach(platform)).data)
      setProblem("")
    } catch (err) {
      setProblem(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setIsLoading(false)
    }
  }, [platform])

  useEffect(() => {
    // After the render, so the loading state is not set while the effect runs
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load, refreshKey])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Automatic replies you sent</CardTitle>
        <CardDescription>
          {log && log.left !== null ? `${log.limit - log.left} of ${log.limit} used in the last 24 hours` : "Every reply sent under other people's posts"}
        </CardDescription>
        <CardAction>
          <Button size="sm" variant="ghost" disabled={isLoading} onClick={load}>
            <RefreshCw data-icon="inline-start" className={isLoading ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {log?.pausedReason && (
          <p role="alert" className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>Automatic replies are paused. {log.pausedReason}</span>
          </p>
        )}
        {problem ? (
          <p className="text-sm text-muted-foreground">{problem}</p>
        ) : !log ? (
          <p className="text-sm text-muted-foreground">Loading replies</p>
        ) : log.comments.length ? (
          <ul className="flex max-h-96 flex-col gap-4 overflow-y-auto">
            {log.comments.map((comment) => (
              <li key={comment._id} className="flex flex-col gap-1 border-t pt-4 first:border-t-0 first:pt-0">
                <p className="text-sm wrap-anywhere">{comment.text || "The words of this reply were not saved."}</p>
                <p className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                  <span>{new Date(comment.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                  {!comment.isConfirmed && <span>Not confirmed, please check {label}</span>}
                  <a href={comment.replyUrl || comment.postUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
                    {comment.replyUrl ? "Open reply" : "Open post"}
                    <ExternalLink className="size-3" />
                  </a>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None yet. To remove one later, open it here and delete it on {label}.</p>
        )}
      </CardContent>
    </Card>
  )
}
