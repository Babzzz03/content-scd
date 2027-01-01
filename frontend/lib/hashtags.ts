import { postLength } from "@/lib/post-length"
import { PLATFORM_CONFIG, type Platform } from "@/lib/types"

// ─── Hashtags inside post text ────────────────────────────────────────────────
// The text the user sees is exactly what gets published, so hashtags live in it
// rather than being added later where nobody can check them.

const toTag = (tag: string) => `#${tag.replace(/^#+/, "").replace(/\s+/g, "")}`

const pattern = (tag: string) =>
  new RegExp(`${toTag(tag).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_])`, "iu")

export const hasHashtag = (text: string, tag: string) => pattern(tag).test(text)

/** Add the hashtags that are missing, stopping before the platform's limit. */
export function addHashtags(text: string, tags: string[], platform: Platform): string {
  let result = text.trimEnd()
  for (const tag of tags) {
    if (!tag.trim() || hasHashtag(result, tag)) continue
    const lastLine = result.split("\n").pop() ?? ""
    const next = `${result}${/^(#\S+\s*)+$/.test(lastLine) ? " " : "\n\n"}${toTag(tag)}`
    if (postLength(platform, next) > PLATFORM_CONFIG[platform].charLimit) break
    result = next
  }
  return result
}

export const removeHashtag = (text: string, tag: string) =>
  text.replace(pattern(tag), "").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").trimEnd()
