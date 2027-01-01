/**
 * Miscellaneous utility helpers shared across the backend.
 */

/** Sleep for `ms` milliseconds */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Random integer between min and max (inclusive) */
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min

/** Random float between min and max */
const randFloat = (min, max) => Math.random() * (max - min) + min

/** Shuffle an array (Fisher-Yates) */
const shuffle = (arr) => {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Pick a random element from an array */
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

/** Clamp a number between min and max */
const clamp = (n, min, max) => Math.min(Math.max(n, min), max)

/** Truncate a string to maxLen and append ellipsis if needed */
const truncate = (str, maxLen) =>
  str.length > maxLen ? str.slice(0, maxLen - 3) + '...' : str

/** Parse safe JSON, return null on failure */
const safeJson = (str) => {
  try { return JSON.parse(str) } catch { return null }
}

/**
 * Extract the first JSON array or object from a string.
 * Useful when an LLM wraps JSON in markdown code fences.
 */
const parseLoose = (text) => {
  try { return JSON.parse(text) } catch { /* fall through */ }
  // The model sometimes leaves a comma before a closing bracket. Strings are
  // matched first and kept as they are, so text like "a, ]" is never changed.
  const repaired = text.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, (_, string) => string ?? '')
  try { return JSON.parse(repaired) } catch { return null }
}

const extractJson = (text) => {
  const direct = parseLoose(text)
  if (direct) return direct
  // Strip markdown fences
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const inFence = fenced && parseLoose(fenced[1].trim())
  if (inFence) return inFence
  // Find first { or [
  const start = text.search(/[\[{]/)
  if (start === -1) return null
  const snippet = text.slice(start)
  const end = snippet.lastIndexOf(snippet[0] === '[' ? ']' : '}')
  return end === -1 ? null : parseLoose(snippet.slice(0, end + 1))
}

/**
 * Coerce an LLM result that should be a list of objects into one.
 * Asked for a single item, the model often returns the bare object, and
 * sometimes wraps the list as { posts: [...] }. Returns null if neither fits.
 * A single carousel also holds a list, its slides. What tells them apart is that
 * a wrapper has next to nothing else in it.
 */
const asList = (parsed) => {
  if (Array.isArray(parsed)) return parsed
  if (!parsed || typeof parsed !== 'object') return null
  const values = Object.values(parsed)
  const isWrapper = values.filter((v) => !Array.isArray(v)).length < 2
  const wrapped = isWrapper && values.find(
    (v) => Array.isArray(v) && v.length && v.every((x) => x && typeof x === 'object' && !Array.isArray(x))
  )
  return wrapped || (values.length ? [parsed] : null)
}

/** Format bytes to human-readable size string */
const formatBytes = (bytes) => {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

/** Get platform-specific character limits */
const PLATFORM_LIMITS = {
  x: { post: 280, reply: 280 },
  linkedin: { post: 3000 },
  instagram: { caption: 2200 },
}

/** Validate platform name */
const isValidPlatform = (p) => ['x', 'linkedin', 'instagram'].includes(p)

module.exports = {
  sleep, randInt, randFloat, shuffle, pick, clamp,
  truncate, safeJson, extractJson, asList, formatBytes,
  PLATFORM_LIMITS, isValidPlatform,
}
