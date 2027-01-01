"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, Puzzle, Search, Send, Square } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { leadsApi, type RobotStatus, type RobotTask } from "@/lib/api/leads"
import { canExtensionFindLeads, closeLeadRobot, openLeadRobot } from "@/lib/extension"

const EXTENSION_URL = process.env.NEXT_PUBLIC_EXTENSION_URL

const WORKING: Record<RobotTask, string> = {
  find: "Finding leads",
  send: "Sending your approved messages",
  replies: "Checking for replies",
}

interface LeadRobotProps {
  campaignId: string
  isPaused: boolean
  /** Changes when a message was approved or a comment was left */
  version: number
  /** New leads, sent messages or replies came in */
  onProgress: () => void
}

/**
 * Finds leads and sends approved messages in the user's own Chrome, through the
 * extension. The server decides every step, so this only starts, stops and shows it.
 * Mount it with a key per campaign.
 */
export function LeadRobot({ campaignId, isPaused, version, onProgress }: LeadRobotProps) {
  const [status, setStatus] = useState<RobotStatus | null>(null)
  const [hasExtension, setHasExtension] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const seen = useRef<string | null>(null)

  const load = useCallback(async () => {
    const latest = await leadsApi.robotStatus(campaignId)
    setStatus(latest)
    const { run } = latest
    const progress = run ? [run.id, run.found, run.sent, run.isRunning].join() : ""
    if (seen.current !== null && seen.current !== progress) onProgress()
    seen.current = progress
  }, [campaignId, onProgress])

  useEffect(() => {
    canExtensionFindLeads().then(setHasExtension)
  }, [])

  useEffect(() => {
    load().catch(() => { /* the notice at the top already says the server is away */ })
  }, [load, version])

  const run = status?.run
  const isRunning = run?.isRunning ?? false
  useEffect(() => {
    if (!isRunning) return
    const timer = setInterval(() => load().catch(() => { /* the next one may work */ }), 4000)
    return () => clearInterval(timer)
  }, [isRunning, load])

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.", { duration: 10_000 })
    } finally {
      setBusy(false)
      load().catch(() => { /* shown on the next change */ })
    }
  }

  const start = (kind: RobotTask) => act(async () => {
    const { id, code } = await leadsApi.startRobot(campaignId, kind)
    try {
      await openLeadRobot(code)
    } catch (err) {
      await leadsApi.stopRobot(id, true)
      // It may still open late, with nothing left to do
      await closeLeadRobot()
      throw err
    }
  })

  const stop = () => act(async () => {
    if (run) await leadsApi.stopRobot(run.id)
    await closeLeadRobot()
  })

  if (hasExtension === null || !status) return null

  if (!hasExtension) {
    return (
      <Alert>
        <Puzzle />
        <AlertTitle>Leads work in your own Chrome</AlertTitle>
        <AlertDescription>
          That is the safest way for your Instagram account. On your computer,{" "}
          {EXTENSION_URL ? (
            <a href={EXTENSION_URL} target="_blank" rel="noreferrer">add the PostFlow extension</a>
          ) : (
            "add the PostFlow extension"
          )}{" "}
          or update it, then reload this page. You can review and approve messages here on any device.
        </AlertDescription>
      </Alert>
    )
  }

  const isOff = busy || isRunning

  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => start("find")} disabled={isOff || isPaused}>
            <Search data-icon="inline-start" />
            Find leads
          </Button>
          <Button size="sm" variant="outline" onClick={() => start("send")} disabled={isOff || isPaused || !status.ready || !status.today.left}>
            <Send data-icon="inline-start" />
            Send messages{status.ready > 0 && ` (${status.ready} ready)`}
          </Button>
          <Button size="sm" variant="outline" onClick={() => start("replies")} disabled={isOff}>
            <MessageCircle data-icon="inline-start" />
            Check replies
          </Button>
          {isRunning && (
            <Button size="sm" variant="destructive" onClick={stop} disabled={busy}>
              <Square data-icon="inline-start" />
              Stop
            </Button>
          )}
          <span className="ml-auto text-xs text-muted-foreground">
            {status.today.sent} of {status.today.cap} messages today
            {status.account && `, from @${status.account.username}`}
          </span>
        </div>

        {status.notYet > 0 && (
          <p className="text-sm text-muted-foreground">
            {status.notYet} approved {status.notYet === 1 ? "message waits" : "messages wait"} for a comment, or for the day after it. See Comment first below.
          </p>
        )}

        {run && (
          <div className="flex items-start gap-2 text-sm" aria-live="polite">
            {isRunning ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
              : run.isProblem ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
              : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <div className="min-w-0">
              {isRunning && <div className="font-medium">{WORKING[run.kind]}</div>}
              <div className="text-muted-foreground">{run.message}</div>
              {isRunning && (
                <div className="text-xs text-muted-foreground">
                  Leave the Instagram window open. You can work beside it.
                </div>
              )}
            </div>
          </div>
        )}

        {status.account?.needsConfirming && (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>Instagram wants to know it is you</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2">
              Open Instagram and finish its check yourself. Nothing runs until you have, because going on could cost you the account.
              <Button size="sm" variant="outline" disabled={busy} onClick={() => act(() => leadsApi.confirmedIdentity(campaignId))}>
                I have confirmed it on Instagram
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
