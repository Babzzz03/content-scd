import type { Platform } from "@/lib/types"

const LINK = /https?:\/\/\S+/g
const COUNTS_ONCE = /[\u0000-\u10FF\u2000-\u200D\u2010-\u201F\u2032-\u2037]/

/**
 * How long a platform says a text is. X counts every link as 23 characters, and
 * emoji and most non-Latin letters as two. The server counts the same way.
 */
export const postLength = (platform: Platform, text: string) =>
  platform === "x"
    ? [...text.replace(LINK, "x".repeat(23))].reduce((n, ch) => n + (COUNTS_ONCE.test(ch) ? 1 : 2), 0)
    : text.length
