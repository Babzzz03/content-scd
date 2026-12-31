"use client"

import { useCallback, useEffect, useState } from "react"
import { CalendarClock, Loader2, SearchCheck } from "lucide-react"
import { toast } from "sonner"
import { SCHEDULED_ON } from "@/components/schedule/held-post-dialog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { postsApi, type ApiPost } from "@/lib/api/posts"
import { canExtensionSchedule } from "@/lib/extension"
import { usePostsContext } from "@/lib/posts-context"

const namesOf = (posts: ApiPost[]) =>
  [...new Set(posts.map((p) => PLATFORM_LABELS[p.platform]))].join(" and ")

/**
 * Posts that X or LinkedIn could hold in their own scheduler, for example ones
 * planned on a phone, and posts where only the user can see if that worked.
 */
export function HandoverNotice() {
  const { scheduledPosts, isHandingOver, handOver, setHandover } = usePostsContext()
  const [waiting, setWaiting] = useState<ApiPost[]>([])
  const [unclear, setUnclear] = useState<ApiPost[]>([])
  const [canSchedule, setCanSchedule] = useState<boolean | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await postsApi.listHandovers()
    setWaiting(data.waiting)
    setUnclear(data.unclear)
  }, [])

  useEffect(() => {
    canExtensionSchedule().then(setCanSchedule)
  }, [])

  // Any change to the shared list may have changed these too
  useEffect(() => {
    load().catch(() => { /* the notice at the top already says the server is away */ })
  }, [load, scheduledPosts])

  const answer = async (post: ApiPost, state: "held" | "none") => {
    setBusyId(post._id)
    try {
      await setHandover(post._id, state)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusyId(null)
      load().catch(() => { /* the next change loads it again */ })
    }
  }

  return (
    <>
      {unclear.map((post) => {
        const label = PLATFORM_LABELS[post.platform]
        const busy = busyId === post._id
        return (
          <Alert key={post._id}>
            <SearchCheck />
            <AlertTitle>Is this post waiting on {label}?</AlertTitle>
            <AlertDescription>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 font-medium text-foreground">{post.content}</div>
                  We could not see if {label} accepted it. Look at{" "}
                  <a href={SCHEDULED_ON[post.platform]} target="_blank" rel="noreferrer">your scheduled posts on {label}</a>.
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button size="sm" disabled={busy} onClick={() => answer(post, "held")}>It is there</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => answer(post, "none")}>It is not there</Button>
                </div>
              </div>
            </AlertDescription>
          </Alert>
        )
      })}

      {waiting.length > 0 && canSchedule !== null && (
        <Alert>
          <CalendarClock />
          <AlertTitle>
            {waiting.length === 1 ? "1 post is" : `${waiting.length} posts are`} not on {namesOf(waiting)} yet
          </AlertTitle>
          <AlertDescription>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                {canSchedule
                  ? `Hand over now, and ${namesOf(waiting)} will send on time by itself. That is the safest way for your account.`
                  : `It is safest when ${namesOf(waiting)} sends on time by itself. To hand over, open this page in Chrome on your computer, with the PostFlow extension.`}
              </div>
              {canSchedule && (
                <Button size="sm" disabled={isHandingOver} onClick={() => handOver(waiting)}>
                  {isHandingOver && <Loader2 data-icon="inline-start" className="animate-spin" />}
                  Hand over{waiting.length > 1 && ` all ${waiting.length}`}
                </Button>
              )}
            </div>
          </AlertDescription>
        </Alert>
      )}
    </>
  )
}
