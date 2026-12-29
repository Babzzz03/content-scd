"use client"

import { useState } from "react"
import { Plus, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"

interface TagListEditorProps {
  id: string
  label: string
  items: string[]
  placeholder: string
  isEditing: boolean
  variant?: "secondary" | "outline"
  onChange: (items: string[]) => void
}

export function TagListEditor({ id, label, items, placeholder, isEditing, variant = "outline", onChange }: TagListEditorProps) {
  const [draft, setDraft] = useState("")

  if (!isEditing && items.length === 0) return null

  const add = () => {
    const value = draft.trim()
    if (value && !items.includes(value)) onChange([...items, value])
    setDraft("")
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={isEditing ? id : undefined}>{label}</Label>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Badge key={item} variant={variant} className="h-auto max-w-full whitespace-normal text-left">
            {item}
            {isEditing && (
              <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(items.filter((i) => i !== item))}>
                <X className="size-2.5" />
              </button>
            )}
          </Badge>
        ))}
      </div>
      {isEditing && (
        <InputGroup>
          <InputGroupInput
            id={id}
            placeholder={placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return
              e.preventDefault()
              add()
            }}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton size="icon-xs" aria-label={`Add to ${label}`} onClick={add} disabled={!draft.trim()}>
              <Plus />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      )}
    </div>
  )
}
