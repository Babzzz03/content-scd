"use client"

import { Ban, MessageCircle } from "lucide-react"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"

interface LeadAnswerProps {
  username: string
  /** They answered before, so only a no is news */
  hasReplied?: boolean
  isOff: boolean
  onAnswer: (saidNo: boolean) => void
}

/** PostFlow does not read messages, so the user says what came back. */
export function LeadAnswer({ username, hasReplied = false, isOff, onAnswer }: LeadAnswerProps) {
  return (
    <>
      {!hasReplied && (
        <Button size="sm" variant="outline" disabled={isOff} onClick={() => onAnswer(false)}>
          <MessageCircle data-icon="inline-start" /> They replied
        </Button>
      )}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button size="sm" variant="ghost" disabled={isOff}><Ban data-icon="inline-start" /> They said no</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Never write to @{username} again?</AlertDialogTitle>
            <AlertDialogDescription>
              Use this when they asked you to stop or are not interested. It counts for all your campaigns and cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => onAnswer(true)}>Never write again</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
