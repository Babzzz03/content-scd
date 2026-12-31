// Shows which accounts are signed in on this computer. The cookies themselves
// are never shown.

const makeRow = (id, isSignedIn) => {
  const { label, loginUrl } = PLATFORMS[id]
  const row = document.createElement("div")
  row.className = `platform-row ${isSignedIn ? "connected" : "missing"}`

  const header = document.createElement("div")
  header.className = "platform-header"
  const dot = document.createElement("div")
  dot.className = `platform-dot ${isSignedIn ? "dot-connected" : "dot-missing"}`
  const info = document.createElement("div")
  info.className = "platform-info"
  const name = document.createElement("div")
  name.className = "platform-name"
  name.textContent = label
  const status = document.createElement("div")
  status.className = `platform-status ${isSignedIn ? "status-found" : "status-missing"}`
  status.textContent = isSignedIn ? "Signed in, ready to connect" : "Not signed in"
  info.append(name, status)
  header.append(dot, info)
  row.append(header)

  if (!isSignedIn) {
    const link = document.createElement("a")
    link.href = loginUrl
    link.target = "_blank"
    link.textContent = `Sign in to ${label}`
    const note = document.createElement("div")
    note.className = "not-logged-in"
    note.append(link)
    row.append(note)
  }
  return row
}

document.addEventListener("DOMContentLoaded", async () => {
  const list = document.getElementById("platforms")
  for (const id of Object.keys(PLATFORMS)) {
    const cookie = await readCookie(id).catch(() => null)
    list.append(makeRow(id, Boolean(cookie)))
  }
  document.getElementById("openPostFlow").addEventListener("click", () => {
    chrome.tabs.create({ url: `${POSTFLOW.site}/settings` })
  })
})
