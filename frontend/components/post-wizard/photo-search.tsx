"use client"

import { useRef, useState, type FormEvent } from "react"
import { Loader2, Search } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api/client"
import { photosApi, type StockPhoto } from "@/lib/api/photos"
import { cn } from "@/lib/utils"

interface PhotoSearchProps {
  /** Search the AI suggested for this post */
  suggestion?: string
  /** Called with a real file, so the photo is handled exactly like an upload */
  onPick: (file: File, previewUrl: string) => void
  className?: string
}

const messageFor = (err: unknown) =>
  err instanceof ApiError ? err.message : "Could not reach photo search. Check your connection and try again."

export function PhotoSearch({ suggestion = "", onPick, className }: PhotoSearchProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [searched, setSearched] = useState("")
  const [photos, setPhotos] = useState<StockPhoto[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [pickingId, setPickingId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lastRequest = useRef(0)

  const search = async (text: string, nextPage = 1) => {
    const term = text.trim()
    if (!term) return
    const requestId = ++lastRequest.current
    setIsSearching(true)
    setError(null)
    if (nextPage === 1) setPhotos([])
    try {
      const { data } = await photosApi.search(term, nextPage)
      // A slower answer to an older search must not replace the newer one
      if (requestId !== lastRequest.current) return
      setPhotos((prev) => (nextPage === 1 ? data.photos : [...prev, ...data.photos]))
      setHasMore(data.hasMore)
      setPage(nextPage)
      setSearched(term)
    } catch (err) {
      if (requestId === lastRequest.current) setError(messageFor(err))
    } finally {
      if (requestId === lastRequest.current) setIsSearching(false)
    }
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (next && !searched && suggestion) {
      setQuery(suggestion)
      search(suggestion)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    // The dialog sits inside the wizard in React's tree, so stop the event there
    e.stopPropagation()
    search(query)
  }

  const handlePick = async (photo: StockPhoto) => {
    setPickingId(photo.id)
    setError(null)
    try {
      const { data } = await photosApi.download(photo.id)
      const blob = await (await fetch(data.dataUrl)).blob()
      onPick(new File([blob], data.name, { type: blob.type }), data.dataUrl)
      setOpen(false)
    } catch (err) {
      setError(messageFor(err))
    } finally {
      setPickingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" className={className}>
          <Search data-icon="inline-start" />
          Search free photos
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Search free photos</DialogTitle>
          <DialogDescription>
            Photos from{" "}
            <a href="https://pixabay.com/" target="_blank" rel="noreferrer" className="underline">Pixabay</a>.
            They show the idea, not your own product, so use your own photo when you have one.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <Input
            aria-label="What should the photo show?"
            placeholder='For example "birthday cake"'
            maxLength={100}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="submit" disabled={!query.trim() || isSearching}>Search</Button>
        </form>

        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="min-h-40 flex-1 overflow-y-auto" aria-busy={isSearching}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.map((photo) => (
              <button
                key={photo.id}
                type="button"
                disabled={pickingId !== null}
                onClick={() => handlePick(photo)}
                aria-label={`Use photo: ${photo.alt}, by ${photo.photographer}`}
                className="group relative aspect-square overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived result links, not worth optimising */}
                <img
                  src={photo.previewUrl}
                  alt=""
                  loading="lazy"
                  className={cn("size-full object-cover transition-opacity", pickingId !== null && pickingId !== photo.id && "opacity-40")}
                />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-2 py-1 text-left text-xs text-white">
                  {photo.photographer}
                </span>
                {pickingId === photo.id && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-white">
                    <Loader2 className="size-6 animate-spin" />
                  </span>
                )}
              </button>
            ))}
            {isSearching && Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="aspect-square rounded-lg" />)}
          </div>
          {!isSearching && !error && searched && !photos.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No photos found for &ldquo;{searched}&rdquo;. Try fewer or simpler words.
            </p>
          )}
          {hasMore && !isSearching && photos.length > 0 && (
            <Button type="button" variant="ghost" className="mt-2 w-full" onClick={() => search(searched, page + 1)}>
              Show more
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
