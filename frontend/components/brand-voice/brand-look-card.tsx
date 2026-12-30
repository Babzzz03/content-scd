"use client"

import { useState, type ReactNode } from "react"
import { ImagePlus, Paintbrush, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { RemoveBackground } from "@/components/post-wizard/remove-background"
import { fileToDataUrl, logoColor } from "@/lib/logo"

const MAX_LOGO_MB = 3

// For a black or white logo on a site without a colour. Each one is dark enough for white text.
const STARTER_COLORS = ["#1d4ed8", "#0f766e", "#15803d", "#b45309", "#b91c1c", "#be185d", "#6d28d9", "#334155"]
const HEX = /^#[0-9a-f]{6}$/i

interface BrandLookCardProps {
  logoUrl: string
  color: string
  /** Colours read from the website, for a quick choice */
  suggestions: string[]
  isEditing: boolean
  onChange: (changes: { logoUrl?: string; primaryColor?: string }) => void
  /** Revert buttons, shown after an autofill */
  actions?: ReactNode
}

export function BrandLookCard({ logoUrl, color, suggestions, isEditing, onChange, actions }: BrandLookCardProps) {
  // Half-typed codes stay here until they are a real colour
  const [draft, setDraft] = useState<string | null>(null)

  // Kept on screen after picking one, so another can still be tried
  const swatches = suggestions.length > 1 ? suggestions : logoUrl && (!color || STARTER_COLORS.includes(color)) ? STARTER_COLORS : []

  const handleLogo = async (file: File) => {
    if (file.size > MAX_LOGO_MB * 1024 * 1024) {
      toast.error("That logo is too large", { description: `Use a file under ${MAX_LOGO_MB} MB` })
      return
    }
    try {
      const data = await fileToDataUrl(file)
      const found = await logoColor(data)
      onChange({ logoUrl: data, ...(found && !color && { primaryColor: found }) })
    } catch {
      toast.error("That logo could not be opened", { description: "Try a PNG, JPG, WebP or SVG file" })
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Paintbrush className="size-4 text-primary" />
            <CardTitle className="text-sm">Logo and Colour</CardTitle>
          </div>
          <div className="flex gap-1">{actions}</div>
        </div>
        <CardDescription className="text-xs">Used on every flyer you make</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="brand-logo">Logo</Label>
          <div className="flex items-center gap-3">
            <div className="flex size-16 shrink-0 items-center justify-center rounded-lg border bg-muted">
              {logoUrl
                ? <img src={logoUrl} alt="Your logo" className="size-full object-contain p-2" />
                : <ImagePlus className="size-5 text-muted-foreground" />}
            </div>
            {isEditing ? (
              <>
                <Input
                  id="brand-logo"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleLogo(file)
                    e.target.value = ""
                  }}
                />
                {logoUrl && (
                  <Button variant="ghost" size="icon" aria-label="Remove logo" onClick={() => onChange({ logoUrl: "" })}>
                    <X />
                  </Button>
                )}
              </>
            ) : !logoUrl && <p className="text-sm text-muted-foreground">No logo yet. Your brand name is printed instead.</p>}
          </div>
        </div>

        {isEditing && logoUrl && (
          <RemoveBackground url={logoUrl} onChange={(_, url) => onChange({ logoUrl: url })} className="w-fit" />
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor="brand-color">Brand colour</Label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="Pick a brand colour"
              value={HEX.test(color) ? color : "#888888"}
              onChange={(e) => { setDraft(null); onChange({ primaryColor: e.target.value }) }}
              disabled={!isEditing}
              className="h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-background p-1 disabled:cursor-default"
            />
            <Input
              id="brand-color"
              placeholder="Not set. Flyers use the template's colours."
              value={draft ?? color}
              aria-invalid={!!draft && !HEX.test(draft)}
              onChange={(e) => {
                const value = e.target.value.trim()
                const done = value === "" || HEX.test(value)
                setDraft(done ? null : value)
                if (done) onChange({ primaryColor: value.toLowerCase() })
              }}
              onBlur={() => setDraft(null)}
              disabled={!isEditing}
            />
          </div>
          {isEditing && swatches.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p id="site-colors" className="text-xs text-muted-foreground">{suggestions.length > 1 ? "Colours on your website" : "No colour found. Pick one so every flyer matches."}</p>
              <ToggleGroup type="single" variant="outline" spacing={2} aria-labelledby="site-colors" value={color} onValueChange={(value) => value && onChange({ primaryColor: value })}>
                {swatches.map((hex) => (
                  <ToggleGroupItem key={hex} value={hex} aria-label={hex}>
                    <span className="size-4 rounded-full border" style={{ background: hex }} />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
