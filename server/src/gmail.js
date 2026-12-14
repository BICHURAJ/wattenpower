import { randomBytes } from 'node:crypto'
import { getConfig } from './config.js'

// Sending email from Watten Power's Gmail account, through the Gmail API. The
// account is connected once with `npm run gmail:connect` (gmailConnect.js),
// which gives the GMAIL_* settings. The permission asked for is sending only:
// the app can't read the mailbox. Sent emails appear in the account's Sent folder.

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
export const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SEND_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'

export const gmailReady = () => Boolean(getConfig().gmail)

const PART = '[^\\s@<>,;:"()\\[\\]\\\\]+'
const EMAIL = new RegExp('^' + PART + '@' + PART + '\\.' + PART + '$')
export const isEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL.test(v)

const fail = (message, status = 502) => Object.assign(new Error(message), { status })
// Headers are one line each: no line breaks from what people typed.
const oneLine = (v) => String(v).replace(/[\r\n\u0000]+/g, ' ').trim() // eslint-disable-line no-control-regex
const wrap = (base64) => base64.replace(/.{76}/g, '$&\r\n')

/** Header text; anything beyond plain ASCII as RFC 2047 encoded words, split to stay under 75 characters each. */
function headerText(value) {
  const text = oneLine(value)
  if (/^[\x20-\x7e]*$/.test(text)) return text
  const words = []
  let part = ''
  for (const ch of text) {
    if (Buffer.byteLength(part + ch) > 42) { words.push(part); part = '' }
    part += ch
  }
  words.push(part)
  return words.map((w) => '=?UTF-8?B?' + Buffer.from(w).toString('base64') + '?=').join('\r\n ')
}

/** A plain-text email with attachments ({ name, contentType, data }), ready for Gmail. Gmail adds From. */
export function buildMessage({ to, cc, replyTo, subject, text, attachments = [] }) {
  const boundary = 'wp-' + randomBytes(16).toString('hex')
  const lines = [
    'To: ' + oneLine(to),
    ...(cc ? ['Cc: ' + oneLine(cc)] : []),
    ...(replyTo ? ['Reply-To: ' + oneLine(replyTo)] : []),
    'Subject: ' + headerText(subject),
    'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="' + boundary + '"',
    '',
    '--' + boundary,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(Buffer.from(text).toString('base64')),
  ]
  for (const a of attachments) {
    const name = oneLine(a.name).replace(/[^\w .()-]/g, '_')
    lines.push(
      '--' + boundary,
      'Content-Type: ' + a.contentType + '; name="' + name + '"',
      'Content-Disposition: attachment; filename="' + name + '"',
      'Content-Transfer-Encoding: base64',
      '',
      wrap(a.data.toString('base64')),
    )
  }
  lines.push('--' + boundary + '--', '')
  return lines.join('\r\n')
}

async function accessToken({ clientId, clientSecret, refreshToken }) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(20000),
  })
  const data = await res.json().catch(() => ({}))
  if (res.ok && data.access_token) return data.access_token
  console.error('[gmail] sign-in failed:', res.status, data.error || '')
  throw fail(data.error === 'invalid_grant'
    ? 'Gmail has been disconnected. An admin needs to connect it again (npm run gmail:connect).'
    : 'Could not sign in to Gmail. Check the Gmail settings on the server.')
}

/** Sends an email; resolves to Gmail's message id. Errors have a message fit to show. */
export async function sendMail(message) {
  const gmail = getConfig().gmail
  if (!gmail) throw fail('Gmail isn’t connected yet. An admin needs to set it up on the server (see "Gmail" in the README).', 503)
  try {
    const token = await accessToken(gmail)
    const res = await fetch(SEND_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: Buffer.from(buildMessage(message)).toString('base64url') }),
      signal: AbortSignal.timeout(30000),
    })
    const data = await res.json().catch(() => ({}))
    if (res.ok) return data.id
    console.error('[gmail] send failed:', res.status, data.error?.message || '')
    throw fail('Gmail didn’t send the email' + (data.error?.message ? ': ' + data.error.message : ' (error ' + res.status + ').'))
  } catch (err) {
    if (err.status) throw err
    console.error('[gmail]', err.message)
    throw fail('No answer from Gmail. Check its Sent folder before trying again, in case the email went.')
  }
}
