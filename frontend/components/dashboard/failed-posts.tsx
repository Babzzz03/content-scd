"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Loader2, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PLATFORM_LABELS } from "@/components/ui/platform-icons"
import { postsApi, type ApiPost } from "@/lib/api/posts"
import { usePostsContext } from "@/lib/posts-context"
import type { Platform } from "@/lib/types"

const SHOWN = 3

/**
 * Posts that did not go out. Loaded on their own because the shared list only
 * holds the latest posts, and an old failure must not drop out of sight.
 */
export function FailedPosts({ platform }: { platform?: Platform }) {
  const { scheduledPosts, publishNow, removeScheduledPost, refresh } = usePostsContext()
  const [posts, setPosts] = useState<ApiPost[]>([])
  const [total, setTotal] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await postsApi.list({ status: "failed", ...(platform && { platform }) })
    setPosts(res.data.posts)
    setTotal(res.data.total)
  }, [platform])

  // Any change to the shared list may have added or cleared a failure
  useEffect(() => {
    load().catch(() => { /* the notice at the top already says the server is away */ })
  }, [load, scheduledPosts])

  const act = async (id: string, action: () => Promise<unknown>, done: string) => {
    setBusyId(id)
    try {
      if ((await action()) === false) return
      setPosts((prev) => prev.filter((p) => p._id !== id))
      setTotal((n) => n - 1)
      toast.success(done)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusyId(null)
    }
  }

  if (!total) return null

  return (
    <Alert variant="destructive">
      <TriangleAlert />
      <AlertTitle>
        {total === 1 ? "1 post needs your attention" : `${total} posts need your attention`}
      </AlertTitle>
      {/* Its own colour, or the buttons all turn red with the alert */}
      <AlertDescription>
        <div className="mt-1 flex flex-col gap-3 text-foreground">
          {posts.slice(0, SHOWN).map((post) => {
            const mayBeLive = Boolean(post.submittedAt)
            const busy = busyId === post._id
            return (
              <div key={post._id} className="flex min-w-0 flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-1 font-medium">
                    {PLATFORM_LABELS[post.platform]}: {post.content}
                  </div>
                  <div className="text-muted-foreground">
                    {post.automationError ?? "This post did not go out."}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {busy && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Working" />}
                  {mayBeLive && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => act(post._id, async () => {
                        await postsApi.update(post._id, { status: "published" })
                        await refresh()
                      }, "Marked as published")}
                    >
                      It is live
                    </Button>
                  )}
                  {post.automationError?.includes("Settings") && (
                    <Button size="sm" variant="outline" asChild>
                      <Link href="/settings" className="no-underline!">Open Settings</Link>
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => act(post._id, async () => {
                      await publishNow(post._id, post.platform)
                      // It has said itself how it went
                      return post.platform !== "x"
                    }, "Trying again. This may take up to a minute.")}
                  >
                    {mayBeLive ? "Post again" : "Try again"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => act(post._id, () => removeScheduledPost(post._id), "Post deleted")}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            )
          })}
          {total > SHOWN && <p>And {total - SHOWN} more. They appear here as you clear these.</p>}
        </div>
      </AlertDescription>
    </Alert>
  )
}
