// Who is signed in to Instagram, read from its own page. Used by the background
// worker on the page's text, and by the lead robot inside the page.

/**
 * Every page carries a block about the viewer. Gives back what it says, null when
 * it says nobody is signed in, and undefined when there is no such block.
 */
const viewerIn = (pageText) => {
  const start = pageText.match(/"PolarisViewer",\s*\[\],\s*(?=\{)/)
  if (!start) return undefined
  const rest = pageText.slice(start.index + start[0].length)
  // A bio can hold anything, also what looks like the end. Only the real end parses
  for (const end of rest.matchAll(/\}(?=,\s*\d+\])/g)) {
    try {
      return JSON.parse(rest.slice(0, end.index + 1)).data
    } catch { /* not the end yet */ }
    if (end.index > 50_000) break
  }
  return undefined
}
