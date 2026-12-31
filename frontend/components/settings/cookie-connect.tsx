"use client"

import { useEffect, useState } from "react"
import { Loader2, Puzzle, Unlink } from "lucide-react"
import { toast } from "sonner"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAccounts } from "@/lib/accounts-context"
import { isExtensionInstalled } from "@/lib/extension"
import type { ConnectedAccount, Platform } from "@/lib/types"

const EXTENSION_URL = process.env.NEXT_PUBLIC_EXTENSION_URL

// ─── Pasting by hand ──────────────────────────────────────────────────────────

const COOKIES: Record<Platform, { name: string; placeholder: string; steps: string[] }> = {
  x: {
    name: "auth_token",
    placeholder: "e.g. a1b2c3d4e5f6a1b2c3d4…",
    steps: [
      "Go to x.com and make sure you're logged in",
      "Open DevTools (F12 on Windows / Cmd+Option+I on Mac)",
      "Application → Cookies → https://x.com (Left panel in Chrome/Edge, Storage tab in Firefox)",
      "Find the cookie named auth_token (Copy the full Value column)",
      "Paste it below, under your username",
    ],
  },
  linkedin: {
    name: "li_at",
    placeholder: "e.g. AQEDARab1cDe…",
    steps: [
      "Go to linkedin.com and make sure you're logged in",
      "Open DevTools (F12 on Windows / Cmd+Option+I on Mac)",
      "Application → Cookies → https://www.linkedin.com (Left panel in Chrome/Edge)",
      "Find the cookie named li_at (Copy the full Value column)",
      "Paste it below, under your username",
    ],
  },
  instagram: {
    name: "sessionid",
    placeholder: "e.g. 12345678%3AabcXYZ…",
    steps: [
      "Go to instagram.com and make sure you're logged in",
      "Open DevTools (F12 on Windows / Cmd+Option+I on Mac)",
      "Application → Cookies → https://www.instagram.com (Left panel in Chrome/Edge)",
      "Find the cookie named sessionid (Copy the full Value column)",
      "Paste it below, under your username",
    ],
  },
}

// ─── Connect ──────────────────────────────────────────────────────────────────

interface CookieConnectProps {
  account: ConnectedAccount
  label: string
  /** When the card's own Disconnect button is about another way of connecting */
  canRemove?: boolean
}

export function CookieConnect({ account, label, canRemove }: CookieConnectProps) {
  const { platform, cookieAccountId, cookieUsername } = account
  const { saveCookie, connectWithExtension, removeCookie } = useAccounts()
  const cookie = COOKIES[platform]

  const [hasExtension, setHasExtension] = useState<boolean | null>(null)
  // Accounts load after this first renders, so the known name is not copied into state
  const [typedUsername, setUsername] = useState<string | null>(null)
  const username = typedUsername ?? cookieUsername ?? account.username ?? ""
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState<"connect" | "save" | "remove" | null>(null)

  useEffect(() => {
    isExtensionInstalled().then(setHasExtension)
  }, [])

  const run = async (kind: "connect" | "save" | "remove", action: () => Promise<string>) => {
    setBusy(kind)
    try {
      toast.success(await action())
      setUsername(null)
      setDraft("")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong. Please try again.", { duration: 9000 })
    } finally {
      setBusy(null)
    }
  }

  const handleConnect = () => run("connect", async () => {
    const connected = await connectWithExtension(platform, username.trim())
    return `${label} connected as @${connected}`
  })

  const handleSave = () => run("save", async () => {
    await saveCookie(platform, username.trim(), draft.trim())
    return `${label} connected`
  })

  const handleRemove = () => run("remove", async () => {
    await removeCookie(platform)
    return `@${cookieUsername} removed`
  })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`username-${platform}`}>{platform === "x" ? "Your @handle" : "Your username"}</Label>
        <Input
          id={`username-${platform}`}
          placeholder={platform === "x" ? "@yourhandle" : "yourusername"}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
        />
        <p className="text-xs text-muted-foreground">
          {platform === "instagram"
            ? "With the extension, this can stay empty. We look up the name of the account you are signed in to."
            : `Use the account you are signed in to on ${label} in this browser.`}
        </p>
      </div>

      {hasExtension === false ? (
        <Alert>
          <Puzzle />
          <AlertTitle>Connect in one click</AlertTitle>
          <AlertDescription>
            {EXTENSION_URL ? (
              <a href={EXTENSION_URL} target="_blank" rel="noreferrer">Add the PostFlow Connect extension</a>
            ) : (
              "Add the PostFlow Connect extension"
            )}{" "}
            to Chrome on your computer, then reload this page.
          </AlertDescription>
        </Alert>
      ) : (
        <Button
          onClick={handleConnect}
          disabled={!hasExtension || busy !== null || (platform !== "instagram" && !username.trim())}
        >
          {busy === "connect" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Puzzle data-icon="inline-start" />}
          {cookieAccountId ? "Connect again" : "Connect"} with the extension
        </Button>
      )}

      {canRemove && cookieAccountId && (
        <Button variant="outline" onClick={handleRemove} disabled={busy !== null}>
          {busy === "remove" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Unlink data-icon="inline-start" />}
          Remove @{cookieUsername} from automation
        </Button>
      )}

      <Accordion type="single" collapsible>
        <AccordionItem value="paste">
          <AccordionTrigger className="text-xs text-muted-foreground">Paste the cookie yourself instead</AccordionTrigger>
          <AccordionContent className="flex flex-col gap-3">
            <ol className="flex list-decimal flex-col gap-1 pl-4 text-xs text-muted-foreground">
              {cookie.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <Label htmlFor={`cookie-${platform}`}>{cookie.name} cookie value</Label>
            <Input
              id={`cookie-${platform}`}
              type="password"
              placeholder={cookie.placeholder}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoComplete="off"
            />
            <Button variant="outline" onClick={handleSave} disabled={busy !== null || !username.trim() || !draft.trim()}>
              {busy === "save" && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Save cookie
            </Button>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  )
}
