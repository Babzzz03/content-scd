/**
 * Instagram (web) selectors — verified 2026-05-23
 *
 * Cookie-based auth: sessionid cookie injected before every run.
 * Instagram frequently changes class names — rely on aria-labels and
 * data-testid where possible, fall back to stable text patterns.
 */
module.exports = {
  LOGIN_URL:  'https://www.instagram.com/accounts/login/',
  HOME_URL:   'https://www.instagram.com/',

  loginUsername: 'input[name="username"]',
  loginPassword: 'input[name="password"]',
  loginSubmit:   'button[type="submit"]',

  // Popups that appear after login
  notNowButton: 'button:has-text("Not Now"), button:has-text("Not now")',

  // Left nav — "Create" / new post entry point
  // Instagram uses both an SVG aria-label AND a span text depending on viewport
  newPostSvg:    'svg[aria-label="New post"]',
  newPostCreate: 'span:has-text("Create")',

  // Sub-menu item "Post" that appears after clicking Create
  postMenuItem: '[role="menuitem"]:has-text("Post"), [role="dialog"] div:has-text("Post")',

  // Upload dialog
  selectFromComputer: 'button:has-text("Select from computer"), button:has-text("Select From Computer"), div[role="button"]:has-text("Select from computer")',
  fileUploadInput:    'input[type="file"]',

  // Crop / filter steps
  nextButton:  'div[role="button"]:has-text("Next"), button:has-text("Next")',

  // Caption — confirmed working selector first, fallbacks after
  captionArea: [
    'div[aria-label*="caption" i] p',
    'div[aria-label*="caption" i] [contenteditable]',
    'div[aria-label*="caption" i] textarea',
    'textarea[placeholder*="caption" i]',
    'textarea[aria-label*="caption" i]',
    '[role="textbox"][aria-label*="caption" i]',
    'div[contenteditable="true"]',
    'p[contenteditable="true"]',
  ].join(', '),

  // Share
  shareButton: 'div[role="button"]:has-text("Share"), button:has-text("Share")',

  // Post-share success indicator (Instagram changes these; cast a wide net)
  shareSuccess: 'div:has-text("Your reel has been shared"), div:has-text("Your post has been shared"), div:has-text("Post shared"), div:has-text("has been shared"), div:has-text("Your photo has been shared")',

  // ── Explore / hashtag browsing (for engage) ────────────────────────────────
  exploreUrl:        'https://www.instagram.com/explore/',
  hashtagUrl:        (tag) => `https://www.instagram.com/explore/tags/${encodeURIComponent(tag.replace(/^#/, ''))}/`,

  // Post grid items on explore / hashtag pages
  postGridItem:  'article a[href*="/p/"], div[style*="flex-direction"] a[href*="/p/"]',

  // Post detail page — comment input and like button
  commentInput:  'textarea[aria-label*="Add a comment"], textarea[placeholder*="Add a comment"]',
  postLikeBtn:   'svg[aria-label="Like"], button:has(svg[aria-label="Like"])',
  postUnlikeBtn: 'svg[aria-label="Unlike"], button:has(svg[aria-label="Unlike"])',

  // ── Lead generation ─────────────────────────────────────────────────────────
  profileUrl:   (username) => `https://www.instagram.com/${String(username).replace(/^@/, '')}/`,
  locationUrl:  (id) => `https://www.instagram.com/explore/locations/${id}/`,

  postText:      'div[data-testid="post-comment-root-0"] span, h1 + div span, div._a9zs span',
}
