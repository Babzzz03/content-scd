"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { CheckCircle2, Loader2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authApi } from "@/lib/api/auth"
import { clearTokens } from "@/lib/api/client"

export default function ResetPasswordPage() {
  // null while the address has not been read yet. The server cannot see what comes after the #
  const [token, setToken] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false)
  const [isDone, setIsDone] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    setToken(window.location.hash.slice(1))
    // Out of the address bar, so it does not stay in the history of a shared computer
    window.history.replaceState(null, "", window.location.pathname)
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== again) {
      setError("The two passwords are not the same.")
      return
    }
    setError("")
    setBusy(true)
    try {
      await authApi.resetPassword(token ?? "", password)
      // Every session has ended, also the one in this browser
      clearTokens()
      setIsDone(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader className="text-center">
        <CardTitle className="text-xl">Choose a new password</CardTitle>
        <CardDescription>You will be signed out everywhere else</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isDone ? (
          <>
            <Alert>
              <CheckCircle2 />
              <AlertTitle>Your password is changed</AlertTitle>
              <AlertDescription>Sign in with the new one.</AlertDescription>
            </Alert>
            <Button asChild><Link href="/login">Sign in</Link></Button>
          </>
        ) : token === "" ? (
          <>
            <Alert variant="destructive">
              <AlertDescription>This link is not complete. Open it again from the email, or ask for a new one.</AlertDescription>
            </Alert>
            <Button asChild><Link href="/forgot-password">Ask for a new link</Link></Button>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="password">New password</Label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
              <p className="text-xs text-muted-foreground">At least 8 characters</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="again">The same password again</Label>
              <Input
                id="again"
                type="password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <Button type="submit" disabled={busy || !token}>
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Save the new password
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
