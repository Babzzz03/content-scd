"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Copy, MessageCircleHeart, Pencil, Plus, Trash2, Users } from "lucide-react"
import { toast } from "sonner"
import { CommentDmDialog } from "@/components/platform/comment-dm-dialog"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { commentDmsApi, type CommentDmRule, type CommentDmRun, type CommentDms } from "@/lib/api/comment-dms"

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

const OUTCOMES: Record<CommentDmRun["outcome"], string> = {
  sent: "Got it",
  pending: "On its way",
  failed: "Instagram did not deliver it",
  skipped: "Not sent",
  gated: "Not sent",
}

// ─── Who got it ───────────────────────────────────────────────────────────────

function Runs({ ruleId }: { ruleId: string }) {
  const [runs, setRuns] = useState<CommentDmRun[] | null>(null)
  const [problem, setProblem] = useState("")

  useEffect(() => {
    let isOpen = true
    commentDmsApi.runs(ruleId)
      .then((rows) => { if (isOpen) setRuns(rows) })
      .catch((err) => { if (isOpen) setProblem(messageOf(err)) })
    return () => { isOpen = false }
  }, [ruleId])

  if (problem) return <p className="text-xs text-muted-foreground">{problem}</p>
  if (!runs) return <Skeleton className="h-10 w-full" />
  if (!runs.length) return <p className="text-xs text-muted-foreground">Nobody has used your keyword yet.</p>
  return (
    <ul className="flex flex-col gap-2 rounded-lg bg-muted/50 p-3 text-xs">
      {runs.map((run) => (
        <li key={run.id} className="flex items-start justify-between gap-3">
          <span className="min-w-0 wrap-anywhere"><span className="font-medium">@{run.who}</span> {run.comment}</span>
          <span className="shrink-0 text-muted-foreground">{run.hasClicked ? "Opened the link" : OUTCOMES[run.outcome] ?? "Not sent"}</span>
        </li>
      ))}
    </ul>
  )
}

// ─── One rule ─────────────────────────────────────────────────────────────────

interface RuleRowProps {
  rule: CommentDmRule
  onEdit: () => void
  onDelete: () => void
  onChanged: () => Promise<void>
}

function RuleRow({ rule, onEdit, onDelete, onChanged }: RuleRowProps) {
  const [isBusy, setIsBusy] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const invitation = `Comment "${(rule.keywords[0] ?? "").toUpperCase()}" and we will send it to you.`

  const toggle = async (isOn: boolean) => {
    setIsBusy(true)
    try {
      await commentDmsApi.setOn(rule.id, isOn)
    } catch (err) {
      toast.error(messageOf(err))
    }
    await onChanged()
    setIsBusy(false)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invitation)
      toast.success("Copied. Put it in your caption.")
    } catch {
      toast.error("Your browser did not allow copying")
    }
  }

  return (
    <li className="flex flex-col gap-3 border-t pt-4 first:border-t-0 first:pt-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            {rule.keywords.map((word) => <Badge key={word} variant="secondary">{word}</Badge>)}
          </div>
          <p className="line-clamp-1 text-xs text-muted-foreground">
            On:{" "}
            {rule.isForEveryPost ? "every post" : !rule.post ? "one post" : rule.post.url
              ? <a href={rule.post.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{rule.post.text}</a>
              : rule.post.text}
          </p>
        </div>
        <Switch checked={rule.isOn} disabled={isBusy} onCheckedChange={toggle} aria-label={`Comment to DM for ${rule.keywords[0]}`} />
      </div>

      <p className="text-sm whitespace-pre-line wrap-anywhere">{rule.message}</p>
      <p className="text-xs text-muted-foreground">
        {rule.stats.sent} sent
        {rule.link && `, ${rule.stats.clicks} opened the link`}
        {rule.stats.failed > 0 && `, ${rule.stats.failed} not delivered`}
      </p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={copy}><Copy data-icon="inline-start" />Copy caption line</Button>
        <Button size="sm" variant="outline" aria-expanded={isOpen} onClick={() => setIsOpen((v) => !v)}><Users data-icon="inline-start" />Who got it</Button>
        <Button size="sm" variant="ghost" disabled={isBusy} onClick={onEdit}><Pencil data-icon="inline-start" />Change</Button>
        <Button size="sm" variant="ghost" disabled={isBusy} onClick={onDelete}><Trash2 data-icon="inline-start" />Delete</Button>
      </div>
      {isOpen && <Runs ruleId={rule.id} />}
    </li>
  )
}

// ─── The card ─────────────────────────────────────────────────────────────────

/** Instagram's own route: only people who ask get a message, so this may run by itself. */
export function CommentDmCard() {
  const [data, setData] = useState<CommentDms | null>(null)
  const [problem, setProblem] = useState("")
  const [editing, setEditing] = useState<CommentDmRule | "new" | null>(null)
  const [deleting, setDeleting] = useState<CommentDmRule | null>(null)

  const load = useCallback(async () => {
    try {
      setData(await commentDmsApi.list())
      setProblem("")
    } catch (err) {
      setProblem(messageOf(err))
    }
  }, [])

  useEffect(() => {
    // After the render, so nothing is set while the effect runs
    const timer = setTimeout(load, 0)
    return () => clearTimeout(timer)
  }, [load])

  const remove = async () => {
    if (!deleting) return
    try {
      await commentDmsApi.remove(deleting.id)
      toast.success("Deleted")
    } catch (err) {
      toast.error(messageOf(err))
    }
    setDeleting(null)
    await load()
  }

  const canAdd = data?.isConnected && !data.needsReconnect

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Comment to DM</CardTitle>
        <CardDescription>Somebody comments your keyword and gets your message at once</CardDescription>
        {canAdd && data.rules.length > 0 && (
          <CardAction>
            <Button size="sm" variant="outline" onClick={() => setEditing("new")}><Plus data-icon="inline-start" />New</Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {problem ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">{problem}</p>
            <Button size="sm" variant="outline" onClick={load}>Try again</Button>
          </div>
        ) : !data ? (
          <Skeleton className="h-20 w-full" />
        ) : !data.isConnected || data.needsReconnect ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-muted-foreground">
              {data.needsReconnect
                ? "Your Instagram connection has ended, so nobody gets a message right now."
                : data.canConnect
                  ? "This needs Instagram connected by signing in there. A connection with the extension is not enough."
                  : "This is part of the paid plans, because it needs the official Instagram connection."}
            </p>
            <Button size="sm" variant="outline" asChild>
              {data.canConnect ? <Link href="/settings">Open Settings</Link> : <Link href="/subscription">See plans</Link>}
            </Button>
          </div>
        ) : data.rules.length ? (
          <ul className="flex flex-col gap-4">
            {data.rules.map((rule) => (
              <RuleRow key={rule.id} rule={rule} onEdit={() => setEditing(rule)} onDelete={() => setDeleting(rule)} onChanged={load} />
            ))}
          </ul>
        ) : (
          <Empty className="p-4">
            <EmptyHeader>
              <EmptyMedia variant="icon"><MessageCircleHeart /></EmptyMedia>
              <EmptyTitle>Turn comments into conversations</EmptyTitle>
              <EmptyDescription>
                Write &quot;Comment PRICE&quot; in your caption. Whoever does gets your price list in their messages, also while you sleep.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setEditing("new")}><Plus data-icon="inline-start" />Set it up</Button>
            </EmptyContent>
          </Empty>
        )}
      </CardContent>

      {editing && (
        <CommentDmDialog
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          posts={data?.posts ?? []}
          onClose={() => setEditing(null)}
          onChanged={load}
        />
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => { if (!open) setDeleting(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this rule?</AlertDialogTitle>
            <AlertDialogDescription>
              Comments with &quot;{deleting?.keywords[0]}&quot; no longer get a message. Take the line out of your caption too. To pause it, use the switch instead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
