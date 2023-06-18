require('dotenv').config({ silent: true })

const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const path = require('path')
const querystring = require('querystring')
const url = require('url')

const axios = require('axios')

const PORT = process.env.PORT || 3000
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`
const ACCOUNT_STORE =
  process.env.ACCOUNT_STORE ||
  path.join(__dirname, '..', 'data', 'linked-accounts.local.json')

const pendingStates = new Map()

const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true)

  if (req.method === 'POST' && parsedUrl.pathname === '/slack/command') {
    return readBody(req, body => handleSlackCommand(req, res, body))
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/auth/start') {
    return handleAuthStart(req, res, parsedUrl.query)
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/auth/callback') {
    return handleAuthCallback(res, parsedUrl.query)
  }

  if (req.method === 'GET' && parsedUrl.pathname === '/health') {
    return sendJson(res, 200, { ok: true })
  }

  sendText(res, 404, 'Not found')
})

server.listen(PORT, () => {
  console.log(`Slack SSO account-linking demo listening on ${BASE_URL}`)
})

function handleSlackCommand(req, res, rawBody) {
  if (!verifySlackRequest(req, rawBody)) {
    return sendText(res, 401, 'Invalid Slack signature')
  }

  const payload = querystring.parse(rawBody)
  const slackUserId = payload.user_id

  if (!slackUserId) {
    return sendText(res, 400, 'Missing Slack user id')
  }

  const authUrl = `${BASE_URL}/auth/start?slack_user_id=${encodeURIComponent(
    slackUserId
  )}`

  sendJson(res, 200, {
    response_type: 'ephemeral',
    text: 'Connect your account to continue.',
    blocks: [
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text:
            'Connect your Qwoted account so this Slack app can retrieve data and trigger actions for you.'
        }
      },
      {
        type: 'actions',
        elements: [
          {
            type: 'button',
            text: {
              type: 'plain_text',
              text: 'Connect account'
            },
            url: authUrl,
            action_id: 'connect_account'
          }
        ]
      }
    ]
  })
}

function handleAuthStart(req, res, query) {
  const slackUserId = query.slack_user_id

  if (!slackUserId) {
    return sendText(res, 400, 'Missing Slack user id')
  }

  const state = crypto.randomBytes(24).toString('hex')
  pendingStates.set(state, {
    slackUserId,
    expiresAt: Date.now() + 10 * 60 * 1000
  })

  let ssoUrl

  try {
    const redirectUri = `${BASE_URL}/auth/callback`
    ssoUrl =
      `${requiredEnv('SSO_AUTHORIZE_URL')}?` +
      querystring.stringify({
        client_id: requiredEnv('SSO_CLIENT_ID'),
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: process.env.SSO_SCOPE || 'openid profile email',
        state
      })
  } catch (error) {
    console.error('SSO start failed:', error.message)
    return sendText(res, 500, 'SSO is not configured')
  }

  res.writeHead(302, { Location: ssoUrl })
  res.end()
}

function handleAuthCallback(res, query) {
  const stateRecord = pendingStates.get(query.state)

  if (!stateRecord || stateRecord.expiresAt < Date.now()) {
    return sendText(res, 400, 'Invalid or expired login state')
  }

  pendingStates.delete(query.state)

  return exchangeCodeForProfile(query.code)
    .then(profile => {
      saveLinkedAccount(stateRecord.slackUserId, profile)
      sendText(
        res,
        200,
        `Account linked for ${profile.email || profile.id}. You can return to Slack.`
      )
    })
    .catch(error => {
      console.error('SSO callback failed:', error.message)
      sendText(res, 500, 'Unable to finish account linking')
    })
}

function exchangeCodeForProfile(code) {
  if (!code) {
    return Promise.reject(new Error('Missing auth code'))
  }

  return axios
    .post(requiredEnv('SSO_TOKEN_URL'), {
      grant_type: 'authorization_code',
      code,
      client_id: requiredEnv('SSO_CLIENT_ID'),
      client_secret: requiredEnv('SSO_CLIENT_SECRET'),
      redirect_uri: `${BASE_URL}/auth/callback`
    })
    .then(tokenResponse =>
      axios.get(requiredEnv('SSO_PROFILE_URL'), {
        headers: {
          Authorization: `Bearer ${tokenResponse.data.access_token}`
        }
      })
    )
    .then(profileResponse => profileResponse.data)
}

function saveLinkedAccount(slackUserId, profile) {
  ensureDirectory(path.dirname(ACCOUNT_STORE))

  const existing = fs.existsSync(ACCOUNT_STORE)
    ? JSON.parse(fs.readFileSync(ACCOUNT_STORE, 'utf8'))
    : {}

  existing[slackUserId] = {
    platformUserId: profile.id,
    email: profile.email,
    linkedAt: new Date().toISOString()
  }

  fs.writeFileSync(ACCOUNT_STORE, JSON.stringify(existing, null, 2))
}

function ensureDirectory(directory) {
  if (!fs.existsSync(directory)) {
    fs.mkdirSync(directory)
  }
}

function verifySlackRequest(req, rawBody) {
  const signingSecret = process.env.SLACK_SIGNING_SECRET

  if (!signingSecret) {
    return process.env.ALLOW_UNSIGNED_SLACK_REQUESTS === 'true'
  }

  const timestamp = req.headers['x-slack-request-timestamp']
  const signature = req.headers['x-slack-signature']

  if (!timestamp || !signature) {
    return false
  }

  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 60 * 5) {
    return false
  }

  const baseString = `v0:${timestamp}:${rawBody}`
  const expected =
    'v0=' +
    crypto
      .createHmac('sha256', signingSecret)
      .update(baseString)
      .digest('hex')

  return safeCompare(expected, signature)
}

function safeCompare(expected, actual) {
  const expectedBuffer = Buffer.from(expected)
  const actualBuffer = Buffer.from(actual)

  return (
    expectedBuffer.length === actualBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, actualBuffer)
  )
}

function readBody(req, callback) {
  let body = ''

  req.on('data', chunk => {
    body += chunk
  })

  req.on('end', () => callback(body))
}

function requiredEnv(name) {
  if (!process.env[name]) {
    throw new Error(`${name} must be configured`)
  }

  return process.env[name]
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(payload))
}

function sendText(res, statusCode, text) {
  res.writeHead(statusCode, { 'Content-Type': 'text/plain' })
  res.end(text)
}
