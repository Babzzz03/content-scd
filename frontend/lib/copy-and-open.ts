/**
 * Copies the words, counts them on the server, then opens the page to paste them on.
 * Nothing opens when the server says no, for example because of a daily limit.
 */
export const copyAndOpen = async (text: string, url: string, count: () => Promise<unknown>) => {
  // Copied before the tab opens: the new tab takes the focus, and Chrome only copies with it
  const isCopied = await navigator.clipboard.writeText(text).then(() => true, () => false)
  if (!isCopied) throw new Error("Your browser did not let us copy the text. Please try again.")
  // Opened before the server is asked, or the browser blocks the new tab
  const tab = window.open("about:blank", "_blank")
  try {
    await count()
  } catch (err) {
    tab?.close()
    throw err
  }
  if (!tab) return
  tab.opener = null
  tab.location.href = url
}
