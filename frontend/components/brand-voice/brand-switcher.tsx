"use client"

import { useState } from "react"
import Link from "next/link"
import { ChevronsUpDown, Loader2, Mic2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useBrandVoice } from "@/lib/brand-voice-context"
import { cn } from "@/lib/utils"

const nameOf = (voice: { brandName: string }) => voice.brandName || "Unnamed brand"

interface BrandSwitcherProps {
  /** Hide the link to the Brand Voice page, where leaving would lose a post in progress */
  hideManage?: boolean
  className?: string
}

/** Shows the brand in use and switches to another. The whole app follows. */
export function BrandSwitcher({ hideManage, className }: BrandSwitcherProps) {
  const { brandVoice, voices, switchTo } = useBrandVoice()
  const [isBusy, setIsBusy] = useState(false)

  if (!voices.length || (hideManage && voices.length < 2)) return null

  const handleSwitch = async (id: string) => {
    if (id === brandVoice.id) return
    setIsBusy(true)
    try {
      await switchTo(id)
      toast.success(`Now writing as ${nameOf(voices.find((v) => v.id === id)!)}`)
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not switch. Please try again.")
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={isBusy}
          aria-label={`Brand voice: ${nameOf(brandVoice)}. Switch brand`}
          className={cn("min-w-0 max-w-48", className)}
        >
          {isBusy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Mic2 data-icon="inline-start" />}
          <span className="truncate">{nameOf(brandVoice)}</span>
          <ChevronsUpDown data-icon="inline-end" className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-60">
        <DropdownMenuLabel>Write as</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={brandVoice.id} onValueChange={handleSwitch}>
          {voices.map((voice) => (
            <DropdownMenuRadioItem key={voice.id} value={voice.id}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{nameOf(voice)}</span>
                {voice.industry && <span className="truncate text-xs text-muted-foreground">{voice.industry}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {!hideManage && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/brand-voice">Add or edit brands</Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
