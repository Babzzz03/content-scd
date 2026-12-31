"use client"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { POINT_LOOKS, SLIDE_LAYOUTS, withLayout } from "@/lib/slide-designs"
import type { SlideDesign, SlideLayout, SlideSide } from "@/lib/types"

const PHOTO = "photo"
const lines = (value: string) => value.split("\n")

interface SlideDesignFieldsProps {
  design?: SlideDesign
  templateName: string
  onChange: (design: SlideDesign | undefined) => void
}

/** Choose how one picture is laid out, and edit the parts only that layout has. */
export function SlideDesignFields({ design, templateName, onChange }: SlideDesignFieldsProps) {
  const update = (changes: Partial<SlideDesign>) => design && onChange({ ...design, ...changes })

  const sideFields = (key: "left" | "right", label: string, withTitle: boolean) => {
    const side: SlideSide = design?.[key] ?? { title: "", items: [] }
    return (
      <div className="flex flex-1 flex-col gap-1.5">
        <Label htmlFor={`design-${key}`} className="text-xs">{label}</Label>
        {withTitle && (
          <Input aria-label={`${label} name`} placeholder="Name" value={side.title} onChange={(e) => update({ [key]: { ...side, title: e.target.value } })} />
        )}
        <Textarea
          id={`design-${key}`}
          rows={3}
          className="resize-none text-sm"
          placeholder={withTitle ? "One point per line" : "One short sentence"}
          value={side.items.join("\n")}
          onChange={(e) => update({ [key]: { ...side, items: withTitle ? lines(e.target.value) : [e.target.value.replace(/\n/g, " ")] } })}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2.5 px-3 py-2.5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="slide-design" className="text-xs">Design</Label>
        <Select
          value={design?.layout ?? PHOTO}
          onValueChange={(value) => onChange(value === PHOTO ? undefined : withLayout(design, value as SlideLayout))}
        >
          <SelectTrigger id="slide-design" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value={PHOTO}>{templateName} photo</SelectItem>
              {SLIDE_LAYOUTS.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>

      {design?.layout === "point" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="slide-look" className="text-xs">Arrangement</Label>
          <Select value={String(design.variant ?? 0)} onValueChange={(value) => update({ variant: Number(value) })}>
            <SelectTrigger id="slide-look" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {POINT_LOOKS.map((label, i) => <SelectItem key={label} value={String(i)}>{label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      )}

      {design?.layout === "point" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="design-number" className="text-xs">Number (optional)</Label>
          <Input
            id="design-number" type="number" min={1} max={99} placeholder="None"
            value={design.number ?? ""}
            onChange={(e) => update({ number: Math.min(99, Math.max(0, Math.floor(Number(e.target.value)))) || undefined })}
          />
        </div>
      )}
      {design?.layout === "stat" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="design-stat" className="text-xs">Big number</Label>
          <Input id="design-stat" maxLength={12} placeholder="60 sec" value={design.stat ?? ""} onChange={(e) => update({ stat: e.target.value })} />
        </div>
      )}
      {(design?.layout === "checklist" || design?.layout === "mistakes") && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="design-items" className="text-xs">List, one per line</Label>
          <Textarea id="design-items" rows={5} className="resize-none text-sm" value={(design.items ?? []).join("\n")} onChange={(e) => update({ items: lines(e.target.value) })} />
        </div>
      )}
      {design?.layout === "compare" && <div className="flex flex-col gap-3 sm:flex-row">{sideFields("left", "Left side", true)}{sideFields("right", "Right side", true)}</div>}
      {design?.layout === "myth" && <div className="flex flex-col gap-3 sm:flex-row">{sideFields("left", "Myth", false)}{sideFields("right", "Fact", false)}</div>}
      {design?.layout === "question" && <div className="flex flex-col gap-3 sm:flex-row">{sideFields("left", "Question", false)}{sideFields("right", "Answer", false)}</div>}
      {design?.layout === "closing" && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="design-button" className="text-xs">Button text</Label>
          <Input id="design-button" maxLength={32} placeholder="Send us a message" value={design.button ?? ""} onChange={(e) => update({ button: e.target.value })} />
        </div>
      )}
    </div>
  )
}
