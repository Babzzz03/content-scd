// Shared by the background worker and the popup
const PLATFORMS = {
  x: { label: "X (Twitter)", cookieName: "auth_token", url: "https://x.com", loginUrl: "https://x.com/login" },
  linkedin: { label: "LinkedIn", cookieName: "li_at", url: "https://www.linkedin.com", loginUrl: "https://www.linkedin.com/login" },
  instagram: { label: "Instagram", cookieName: "sessionid", url: "https://www.instagram.com", loginUrl: "https://www.instagram.com/accounts/login/" },
}

const readCookie = async (platform) => {
  const { url, cookieName } = PLATFORMS[platform]
  return (await chrome.cookies.get({ url, name: cookieName }))?.value || null
}
