/**
 * Sending email, through Brevo. Its free plan allows 300 a day and only asks to
 * confirm one sender address, so no domain is needed to begin.
 *
 * Plain HTTP on purpose: small hosting plans often block the ports email uses.
 */
const axios = require('axios')
const logger = require('../utils/logger')

const BASE = process.env.BREVO_BASE_URL || 'https://api.brevo.com/v3'

const isConfigured = () => Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM)

const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Each line becomes a paragraph. A button is optional: { label, url } */
const layout = (lines, button) => `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f5f5f5;font-family:Arial,sans-serif;color:#171717">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:32px">
<p style="margin:0 0 24px;font-size:18px;font-weight:bold">PostFlow</p>
${lines.map((line) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${escapeHtml(line)}</p>`).join('\n')}
${button ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:15px">${escapeHtml(button.label)}</a></p>` : ''}
</div></body></html>`

const sendEmail = async ({ to, subject, lines, button }) => {
  if (!isConfigured()) throw new Error('Email is not set up: BREVO_API_KEY and EMAIL_FROM are missing')
  try {
    await axios.post(`${BASE}/smtp/email`, {
      sender: { name: 'PostFlow', email: process.env.EMAIL_FROM },
      to: [{ email: to }],
      subject,
      htmlContent: layout(lines, button),
      textContent: [...lines, ...(button ? [`${button.label}: ${button.url}`] : [])].join('\n\n'),
    }, { headers: { 'api-key': process.env.BREVO_API_KEY }, timeout: 15_000 })
  } catch (err) {
    // The error itself carries the request, and with it our key
    throw new Error(`Email was not sent: ${err.response?.data?.message || err.code || err.message}`)
  }
  logger.info('Email sent', { subject })
}

module.exports = { isConfigured, sendEmail }
