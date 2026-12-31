"use client"

import { useState } from "react"
import { Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { useBrandVoice } from "@/lib/brand-voice-context"
import type { BrandVoiceSummary } from "@/lib/types"

/** A brand voice cannot be brought back, so this always asks first. */
export function DeleteBrand({ brand }: { brand: BrandVoiceSummary }) {
  const { remove } = useBrandVoice()
  const [isOpen, setIsOpen] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const name = brand.brandName || "this brand"

  const handleDelete = async () => {
    setIsBusy(true)
    try {
      await remove(brand.id)
      setIsOpen(false)
      toast.success("Brand voice deleted")
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not delete it. Please try again.")
    } finally {
      setIsBusy(false)
    }
  }

  return (
    <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Delete ${name}`}>
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Its voice, logo and flyer style are removed for good. Posts you already made stay as they are.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isBusy}>Keep it</AlertDialogCancel>
          <Button variant="destructive" onClick={handleDelete} disabled={isBusy}>
            {isBusy && <Loader2 data-icon="inline-start" className="animate-spin" />}
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
