import 'dotenv/config'
import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { GMAIL_SCOPE, TOKEN_URL } from './gmail.js'

// npm run gmail:connect -- connects the Gmail account works orders are sent
// from. Run it on a computer with a browser, with GMAIL_CLIENT_ID and
// GMAIL_CLIENT_SECRET set in server/.env (README > Gmail). It prints the
// GMAIL_REFRESH_TOKEN line to add to server/.env (and docker.env).

const clientId = String(process.env.GMAIL_CLIENT_ID || '').trim()
const clientSecret = String(process.env.GMAIL_CLIENT_SECRET || '').trim()
if (!clientId || !clientSecret) {
  console.error('Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in server/.env first (README > Gmail).')
  process.exit(1)
}

const state = randomBytes(24).toString('base64url')
const verifier = randomBytes(48).toString('base64url')
let redirect = ''

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname !== '/') return res.writeHead(404).end()
  if (url.searchParams.get('state') !== state) return res.writeHead(400).end('This sign-in link is out of date.')
  const finish = (message, exitCode) => {
    process.exitCode = exitCode
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' }).end(message + '\nYou can close this tab.')
    server.close()
  }
  try {
    const code = url.searchParams.get('code')
    if (!code) throw new Error(url.searchParams.get('error') || 'Google returned no code')
    const r = await fetch(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }),
    })
    const data = await r.json()
    if (!data.refresh_token) throw new Error(data.error_description || data.error || 'Google gave no refresh token')
    if (!String(data.scope || '').split(' ').includes(GMAIL_SCOPE)) throw new Error('permission to send email was not given')
    console.log('\nConnected. Add this line to server/.env (and docker.env), keep it secret, and restart the server:\n\nGMAIL_REFRESH_TOKEN=' + data.refresh_token + '\n')
    finish('Gmail is connected. Go back to the terminal for the last step.', 0)
  } catch (err) {
    console.error('Not connected: ' + err.message)
    finish('Not connected. See the terminal.', 1)
  }
})

server.listen(0, '127.0.0.1', () => {
  redirect = 'http://127.0.0.1:' + server.address().port
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: GMAIL_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  })
  console.log('Open this address, and sign in with the Gmail account works orders should come from:\n\nhttps://accounts.google.com/o/oauth2/v2/auth?' + params + '\n')
})
