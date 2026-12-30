"use client"

import { useMemo, type ReactNode } from "react"
import { LayoutTemplate } from "lucide-react"
import { FlyerCanvas } from "@/components/post-wizard/flyer-canvas"
import { FlyerBrandContext } from "@/components/post-wizard/flyer-layouts"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { FLYER_FONTS } from "@/lib/flyer-fonts"
import { FLYER_LOOKS, lookFor, stylesIn, type FlyerLook } from "@/lib/flyer-style"
import type { BrandVoice } from "@/lib/types"

// Select and ToggleGroup cannot hold an empty value
const AUTO = "auto"

interface FlyerLookCardProps {
  brand: Partial<BrandVoice>
  isEditing: boolean
  onChange: (changes: { flyerLook?: string; flyerFont?: string }) => void
  /** Revert buttons, shown after an autofill */
  actions?: ReactNode
}

function Samples({ look, count, logoUrl }: { look: FlyerLook; count: number; logoUrl?: string }) {
  return (
    <div className="grid w-full gap-1.5" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
      {stylesIn(look).slice(0, count).map((template) => (
        <FlyerCanvas key={template.id} template={{ ...template, aspectRatio: "4:5" }} logoUrl={logoUrl || null} previewMode className="rounded-md" />
      ))}
    </div>
  )
}

export function FlyerLookCard({ brand, isEditing, onChange, actions }: FlyerLookCardProps) {
  const { flyerLook = "", flyerFont = "", brandName = "", primaryColor = "", logoUrl } = brand
  const look = lookFor(flyerLook)
  const font = FLYER_FONTS.find((f) => f.id === flyerFont)
  const flyerBrand = useMemo(
    () => ({ name: brandName, color: primaryColor, website: "", font: font?.css }),
    [brandName, primaryColor, font?.css]
  )

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="size-4 text-primary" />
            <CardTitle className="text-sm">Flyer Style</CardTitle>
          </div>
          <div className="flex gap-1">{actions}</div>
        </div>
        <CardDescription className="text-xs">
          Posts rotate between the designs in your look, always with your logo, colour and font. They differ, but they all look like you.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FlyerBrandContext.Provider value={flyerBrand}>
          {isEditing ? (
            <div className="flex flex-col gap-2">
              <Label id="flyer-look">Look</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                spacing={2}
                aria-labelledby="flyer-look"
                value={look?.id ?? AUTO}
                onValueChange={(value) => value && onChange({ flyerLook: value === AUTO ? "" : value })}
                className="grid w-full grid-cols-1 sm:grid-cols-2"
              >
                {FLYER_LOOKS.map((option) => (
                  <ToggleGroupItem key={option.id} value={option.id} className="h-auto w-full flex-col items-start gap-2 p-2.5 text-left whitespace-normal data-[state=on]:border-primary">
                    <Samples look={option} count={3} logoUrl={logoUrl} />
                    <span className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium">{option.name}</span>
                      <span className="text-xs font-normal text-muted-foreground">{option.description}</span>
                    </span>
                  </ToggleGroupItem>
                ))}
                <ToggleGroupItem value={AUTO} className="h-auto w-full flex-col items-start gap-0.5 p-2.5 text-left whitespace-normal data-[state=on]:border-primary sm:col-span-2">
                  <span className="text-sm font-medium">Automatic</span>
                  <span className="text-xs font-normal text-muted-foreground">Match each post by its mood, using every design we have</span>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          ) : look ? (
            <div className="flex flex-col gap-2">
              <Samples look={look} count={3} logoUrl={logoUrl} />
              <p className="text-sm font-medium">{look.name}</p>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Automatic. Each post gets a design that fits its mood.</p>
          )}
        </FlyerBrandContext.Provider>

        <div className="flex flex-col gap-2">
          <Label htmlFor="flyer-font">Headline font</Label>
          <Select value={flyerFont || AUTO} onValueChange={(value) => onChange({ flyerFont: value === AUTO ? "" : value })} disabled={!isEditing}>
            <SelectTrigger id="flyer-font" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={AUTO}>Each design&apos;s own font</SelectItem>
                {FLYER_FONTS.filter((f) => f.id !== "default").map((f) => (
                  <SelectItem key={f.id} value={f.id}><span style={{ fontFamily: f.css }}>{f.name}</span></SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  )
}
