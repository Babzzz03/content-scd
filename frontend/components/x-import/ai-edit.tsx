"use client"

import { useState, type FormEvent } from "react"
import { Loader2, Sparkles, Undo2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { generateApi, type TextEdit } from "@/lib/api/generate"
import type { Platform } from "@/lib/types"

const READY_EDITS: { id: TextEdit; label: string }[] = [
  { id: "improve", label: "Improve it" },
  { id: "shorter", label: "Shorter" },
  { id: "own", label: "In other words" },
  { id: "brand", label: "My brand voice" },
]

interface AiEditProps {
  text: string
  platform: Platform
  disabled?: boolean
  onChange: (text: string) => void
  /** The text must not change while the AI is working on it */
  onBusyChange: (isBusy: boolean) => void
}

/** Changes a text with AI, in one press or in the user's own words. Every change can be undone. */
export function AiEdit({ text, platform, disabled, onChange, onBusyChange }: AiEditProps) {
  const [instruction, setInstruction] = useState("")
  const [working, setWorking] = useState<TextEdit | "custom" | null>(null)
  const [earlier, setEarlier] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const isOff = disabled || Boolean(working) || !text.trim()

  const change = async (edit: TextEdit | "custom") => {
    setWorking(edit)
    onBusyChange(true)
    setError(null)
    try {
      const { data } = await generateApi.edit({ text, platform, ...(edit === "custom" ? { instruction } : { edit }) })
      setEarlier((list) => [...list, text])
      onChange(data.text)
      if (edit === "custom") setInstruction("")
    } catch (err) {
      setError(err instanceof Error ? err.message : "The text could not be changed. Please try again.")
    } finally {
      setWorking(null)
      onBusyChange(false)
    }
  }

  const undo = () => {
    onChange(earlier[earlier.length - 1])
    setEarlier(earlier.slice(0, -1))
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!isOff && instruction.trim()) change("custom")
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {READY_EDITS.map(({ id, label }) => (
          <Button key={id} type="button" size="sm" variant="outline" disabled={isOff} onClick={() => change(id)}>
            {working === id ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Sparkles data-icon="inline-start" />}
            {label}
          </Button>
        ))}
        {earlier.length > 0 && (
          <Button type="button" size="sm" variant="ghost" disabled={disabled || Boolean(working)} onClick={undo}>
            <Undo2 data-icon="inline-start" />
            Undo
          </Button>
        )}
      </div>
      <form onSubmit={handleSubmit}>
        <InputGroup>
          <InputGroupInput
            aria-label="Tell the AI what to change"
            placeholder="Or tell the AI what to change..."
            maxLength={500}
            value={instruction}
            disabled={disabled || Boolean(working)}
            onChange={(e) => setInstruction(e.target.value)}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton type="submit" disabled={isOff || !instruction.trim()}>
              {working === "custom" && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Change
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </form>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
