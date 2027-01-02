"use client"

import { useState } from "react"
import { Sparkles, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { TagInput } from "@/components/leads/tag-input"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { commentDmsApi, type CommentDmInput, type CommentDmRule, type RulePost } from "@/lib/api/comment-dms"

const EVERY_POST = "every"
const KEEP = "keep"
/** Instagram gives a message with a button less room */
const MAX_MESSAGE = 1000
const MAX_MESSAGE_WITH_LINK = 640

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Please try again.")

interface CommentDmDialogProps {
  /** Null makes a new one */
  rule: CommentDmRule | null
  posts: RulePost[]
  onClose: () => void
  /** Also after a lost answer, because the change may have gone through */
  onChanged: () => void
}

/** Mount it with a key per rule, so it starts from what that rule says. */
export function CommentDmDialog({ rule, posts, onClose, onChanged }: CommentDmDialogProps) {
  const [formId] = useState(() => `${Date.now()}-${Math.random()}`)
  const [target, setTarget] = useState(!rule || rule.isForEveryPost ? EVERY_POST : rule.post?._id ?? KEEP)
  const [keywords, setKeywords] = useState(rule?.keywords ?? [])
  const [offer, setOffer] = useState("")
  const [link, setLink] = useState(rule?.link ?? "")
  const [linkTitle, setLinkTitle] = useState(rule?.linkTitle ?? "")
  const [message, setMessage] = useState(rule?.message ?? "")
  const [replies, setReplies] = useState((rule?.replies ?? []).join("\n"))
  const [missing, setMissing] = useState("")
  const [busy, setBusy] = useState<"write" | "save" | null>(null)

  const hasLink = Boolean(link.trim())
  const limit = hasLink ? MAX_MESSAGE_WITH_LINK : MAX_MESSAGE
  const length = message.trim().length
  // An older post that the list no longer shows
  const choices = rule?.post && !posts.some((p) => p._id === rule.post!._id) ? [rule.post, ...posts] : posts
  const postId = target === EVERY_POST ? "" : target

  const write = async () => {
    setBusy("write")
    try {
      const made = await commentDmsApi.suggest({ offer: offer.trim(), link: link.trim(), postId })
      setMessage(made.message)
      setReplies(made.replies.join("\n"))
      setMissing(made.missing)
      if (made.linkTitle) setLinkTitle(made.linkTitle)
      // Words the user chose are theirs, and the caption may name them already
      setKeywords((old) => (old.length ? old : made.keywords))
    } catch (err) {
      toast.error(messageOf(err))
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    setBusy("save")
    const input: CommentDmInput = {
      postId, keywords, message: message.trim(), link: link.trim(), linkTitle: linkTitle.trim(),
      replies: replies.split("\n").map((r) => r.trim()).filter(Boolean),
    }
    try {
      if (rule) await commentDmsApi.update(rule.id, { ...input, version: rule.version })
      else await commentDmsApi.create({ ...input, formId })
      toast.success(rule ? "Saved" : "Switched on. New comments with your keyword get the message.")
      onChanged()
      onClose()
    } catch (err) {
      toast.error(messageOf(err))
      onChanged()
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{rule ? "Change this message" : "New comment to DM"}</DialogTitle>
          <DialogDescription>
            Each person gets it once. Only comments written while it is on are answered.
          </DialogDescription>
        </DialogHeader>

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="dm-post">When somebody comments on</FieldLabel>
            <Select value={target} onValueChange={setTarget} disabled={busy !== null}>
              <SelectTrigger id="dm-post" className="w-full min-w-0 *:data-[slot=select-value]:block *:data-[slot=select-value]:truncate">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="max-w-(--radix-select-trigger-width)">
                <SelectGroup>
                  <SelectItem value={EVERY_POST}>Every post, also the ones you post later</SelectItem>
                  {target === KEEP && <SelectItem value={KEEP}>The post it has now</SelectItem>}
                  {choices.map((p) => <SelectItem key={p._id} value={p._id}>{p.text}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel htmlFor="dm-keywords">and uses one of these words</FieldLabel>
            <TagInput id="dm-keywords" value={keywords} onChange={setKeywords} max={10} placeholder="price, and press Enter" />
            <FieldDescription>Capitals do not matter. Choose a word nobody writes by accident.</FieldDescription>
          </Field>

          <Field>
            <FieldLabel htmlFor="dm-link">Link, if there is one</FieldLabel>
            <Input id="dm-link" type="url" inputMode="url" placeholder="https://yourshop.com/prices" value={link} disabled={busy !== null} onChange={(e) => setLink(e.target.value)} />
          </Field>

          <Field>
            <FieldLabel htmlFor="dm-offer">What should they get?</FieldLabel>
            <Textarea
              id="dm-offer" rows={2} maxLength={500} value={offer} disabled={busy !== null}
              placeholder="Our price list. Cupcakes from 5,000 for a box of 6, cakes from 25,000"
              onChange={(e) => setOffer(e.target.value)}
            />
            <Button type="button" variant="outline" size="sm" className="self-start" disabled={busy !== null || !offer.trim()} onClick={write}>
              {busy === "write" ? <Spinner data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />}
              Write it for me
            </Button>
          </Field>

          {missing && (
            <Alert>
              <TriangleAlert />
              <AlertDescription>Before you switch this on, add: {missing}</AlertDescription>
            </Alert>
          )}

          <Field data-invalid={length > limit || undefined}>
            <FieldLabel htmlFor="dm-message">The message they get</FieldLabel>
            <Textarea id="dm-message" rows={4} value={message} disabled={busy !== null} aria-invalid={length > limit || undefined} onChange={(e) => setMessage(e.target.value)} />
            <FieldDescription>{length} of {limit} characters</FieldDescription>
          </Field>

          {hasLink && (
            <Field>
              <FieldLabel htmlFor="dm-button">Words on the button</FieldLabel>
              <Input id="dm-button" maxLength={20} placeholder="Open link" value={linkTitle} disabled={busy !== null} onChange={(e) => setLinkTitle(e.target.value)} />
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="dm-replies">Answer under their comment, if you want one</FieldLabel>
            <Textarea id="dm-replies" rows={3} placeholder={"Just sent it to you\nCheck your messages"} value={replies} disabled={busy !== null} onChange={(e) => setReplies(e.target.value)} />
            <FieldDescription>Up to 5, one on each line. They take turns.</FieldDescription>
          </Field>
        </FieldGroup>

        <DialogFooter>
          <Button variant="outline" disabled={busy !== null} onClick={onClose}>Cancel</Button>
          <Button disabled={busy !== null || !keywords.length || !length || length > limit} onClick={save}>
            {busy === "save" && <Spinner data-icon="inline-start" />}
            {rule ? "Save" : "Switch on"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
