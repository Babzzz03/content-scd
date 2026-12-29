"use client"

import { useState } from "react"
import { CircleAlert, Globe, Loader2, Sparkles } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import { brandVoiceApi, type WebsiteBrandDraft } from "@/lib/api/brand-voice"

interface WebsiteAutofillProps {
  initialUrl?: string
  disabled?: boolean
  onFilled: (draft: WebsiteBrandDraft) => void
}

export function WebsiteAutofill({ initialUrl = "", disabled, onFilled }: WebsiteAutofillProps) {
  const [url, setUrl] = useState(initialUrl)
  const [isReading, setIsReading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsReading(true)
    try {
      onFilled(await brandVoiceApi.fromWebsite(url.trim()))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.")
    } finally {
      setIsReading(false)
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Globe className="size-4 text-primary" />
          <CardTitle className="text-sm">Fill this in from your website</CardTitle>
        </div>
        <CardDescription className="text-xs">
          AI reads your site and drafts your whole brand voice. You check it and change anything before saving.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row">
          <Label htmlFor="brand-website" className="sr-only">Website address</Label>
          <InputGroup>
            <InputGroupAddon>
              <Globe />
            </InputGroupAddon>
            <InputGroupInput
              id="brand-website"
              inputMode="url"
              autoComplete="url"
              placeholder="yourbusiness.com"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-invalid={!!error}
              disabled={isReading}
            />
          </InputGroup>
          <Button type="submit" disabled={disabled || isReading || !url.trim()}>
            {isReading ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Sparkles data-icon="inline-start" />}
            {isReading ? "Reading your site..." : "Fill with AI"}
          </Button>
        </form>
        {error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
