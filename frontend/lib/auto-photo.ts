import { photosApi, type StockPhoto } from "@/lib/api/photos"
import type { FlyerContent } from "@/lib/types"

// Finds a fitting free photo for every picture that has words for one, so a post
// looks finished before the user has done anything.

const USED_KEY = "pf_used_photos"
const REMEMBERED = 80
/** The best matches come first. Further down they hardly fit any more */
const GOOD_MATCHES = 12

const usedLately = (): number[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(USED_KEY) ?? "[]")
    return Array.isArray(saved) ? saved.filter((id): id is number => typeof id === "number") : []
  } catch {
    return []
  }
}

const remember = (id: number) => {
  try {
    localStorage.setItem(USED_KEY, JSON.stringify([id, ...usedLately().filter((used) => used !== id)].slice(0, REMEMBERED)))
  } catch { /* private browsing: photos may repeat, nothing breaks */ }
}

/** A good match that was not used lately. When all were, the one used longest ago: a familiar photo beats a wrong one. */
const choose = (photos: StockPhoto[], taken: Set<number>) => {
  const used = usedLately()
  const free = photos.slice(0, GOOD_MATCHES).filter((p) => !taken.has(p.id))
  const matching = free.filter((p) => p.isGoodMatch)
  const good = matching.length ? matching : free.slice(0, 1)
  return good.find((p) => !used.includes(p.id)) ?? good.sort((a, b) => used.indexOf(b.id) - used.indexOf(a.id))[0]
}

/** A photo for these words, or null when there is none. `taken` holds the ones this post already has. */
export const findPhoto = async (query: string, taken: Set<number>): Promise<string | null> => {
  const { data } = await photosApi.search(query)
  const photo = choose(data.photos, taken)
  if (!photo) return null
  // Before the download, so another slide cannot choose it meanwhile
  taken.add(photo.id)
  const { data: file } = await photosApi.download(photo.id)
  remember(photo.id)
  return file.dataUrl
}

/** Pictures that want a photo and have none. */
export const needsPhoto = (flyer: FlyerContent) => Boolean(flyer.photoQuery) && !flyer.imageUrl && !flyer.customImageUrl
