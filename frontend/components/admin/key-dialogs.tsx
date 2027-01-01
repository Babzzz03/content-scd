"use client"

import { useState } from "react"
import { CheckCircle2, XCircle } from "lucide-react"
import { toast } from "sonner"
import { messageOf } from "@/components/admin/parts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { adminApi, type AddedKey, type AdminKey } from "@/lib/api/admin"

interface DialogProps { onClose: () => void; onDone: () => void }

/** The form, its button and its error, the same for all three */
const useSave = ({ onClose, onDone }: DialogProps) => {
  const [busy, setBusy] = useState(false)
  const save = async (run: () => Promise<string>) => {
    setBusy(true)
    try {
      toast.success(await run())
      onDone()
      onClose()
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }
  return { busy, save }
}

const placesHelp = (each: number) =>
  `Each customer takes ${each}, for Instagram and LinkedIn. Zernio gives 2 free per workspace and charges for every one above that.`

// ─── Add ──────────────────────────────────────────────────────────────────────

export function AddKeysDialog({ placesEach, onClose, onDone }: DialogProps & { placesEach: number }) {
  const [text, setText] = useState("")
  const [places, setPlaces] = useState(String(placesEach))
  const [results, setResults] = useState<AddedKey[] | null>(null)
  const [busy, setBusy] = useState(false)

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      setResults(await adminApi.addKeys(text, Number(places)))
      setText("")
      onDone()
    } catch (err) {
      toast.error(messageOf(err), { duration: 10_000 })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Zernio keys</DialogTitle>
          <DialogDescription>Paste one or more, each on its own line. We check every key, then store it encrypted.</DialogDescription>
        </DialogHeader>
        {results ? (
          <>
            <ul className="flex flex-col gap-3 text-sm">
              {results.map((r) => (
                <li key={r.hint + r.message} className="flex gap-2">
                  {r.isAdded ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />}
                  <span><span className="font-medium">Ending in {r.hint}:</span> {r.message}</span>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button variant="outline" onClick={() => setResults(null)}>Add more</Button>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={handleAdd} className="flex flex-col gap-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="new-keys">Keys</FieldLabel>
                <Textarea id="new-keys" value={text} onChange={(e) => setText(e.target.value)} rows={5} required spellCheck={false} autoComplete="off" className="font-mono" />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-places">Places on each key</FieldLabel>
                <Input id="new-places" type="number" min={placesEach} max={100000} required value={places} onChange={(e) => setPlaces(e.target.value)} />
                <FieldDescription>{placesHelp(placesEach)}</FieldDescription>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Go back</Button>
              <Button type="submit" disabled={busy || !text.trim()}>{busy && <Spinner data-icon="inline-start" />}Check and add</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Change ───────────────────────────────────────────────────────────────────

export function EditKeyDialog({ item, placesEach, ...rest }: DialogProps & { item: AdminKey; placesEach: number }) {
  const [label, setLabel] = useState(item.label)
  const [places, setPlaces] = useState(String(item.capacity))
  const [isOpen, setIsOpen] = useState(!item.isPaused)
  const { busy, save } = useSave(rest)

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault()
    // Only what changed, so the list of changes says what really happened
    save(() => adminApi.updateKey(item._id, {
      ...(label.trim() !== item.label && { label: label.trim() }),
      ...(Number(places) !== item.capacity && { capacity: Number(places) }),
      ...(isOpen === item.isPaused && { isPaused: !isOpen }),
    }))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && rest.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change {item.label}</DialogTitle>
          <DialogDescription>The key ending in {item.hint}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="key-name">Name</FieldLabel>
              <Input id="key-name" value={label} maxLength={60} required onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="key-places">Places</FieldLabel>
              <Input id="key-places" type="number" min={Math.max(placesEach, item.taken)} max={100000} required value={places} onChange={(e) => setPlaces(e.target.value)} />
              <FieldDescription>{placesHelp(placesEach)}</FieldDescription>
            </Field>
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="key-open">Takes new customers</FieldLabel>
                <FieldDescription>When off, the customers it has go on as usual.</FieldDescription>
              </FieldContent>
              <Switch id="key-open" checked={isOpen} onCheckedChange={setIsOpen} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={rest.onClose} disabled={busy}>Go back</Button>
            <Button type="submit" disabled={busy}>{busy && <Spinner data-icon="inline-start" />}Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Replace ──────────────────────────────────────────────────────────────────

export function ReplaceKeyDialog({ item, ...rest }: DialogProps & { item: AdminKey }) {
  const [key, setKey] = useState("")
  const { busy, save } = useSave(rest)

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && rest.onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Replace {item.label}</DialogTitle>
          <DialogDescription>
            For when the old key was deleted or seen by somebody. Make the new one in the same Zernio workspace, then nobody has to connect again.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); save(() => adminApi.replaceKey(item._id, key.trim())) }} className="flex flex-col gap-4">
          <Field>
            <FieldLabel htmlFor="replacement">New key</FieldLabel>
            <Input id="replacement" type="password" autoComplete="off" required minLength={8} value={key} onChange={(e) => setKey(e.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={rest.onClose} disabled={busy}>Go back</Button>
            <Button type="submit" disabled={busy || !key.trim()}>{busy && <Spinner data-icon="inline-start" />}Check and replace</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
