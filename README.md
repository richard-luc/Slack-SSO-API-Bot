# Slack SSO API Bot

A focused Slackbot project for account linking, SSO/OAuth handoff, and
API-backed Slack workflows.

The main app lets a Slack user start authentication from Slack, complete login
through an external SSO provider, and return with their Slack identity mapped to
a platform account. That linked account can then be used to retrieve REST API
data, trigger platform actions, and enforce per-user authorization from Slack.

## Highlights

* Slack slash command endpoint.
* Slack request verification with a signing secret.
* Ephemeral "Connect account" response with an interactive button.
* SSO/OAuth authorization redirect.
* Short-lived `state` validation for account-linking protection.
* Authorization-code exchange for a platform user profile.
* Local Slack user to platform account mapping.
* Heroku-friendly environment configuration and health check.

## Structure

```text
.
+-- src/
|   +-- server.js
|   +-- README.md
+-- data/
|   +-- linked-accounts.local.json  # created locally, ignored by git
+-- legacy/
|   +-- dash-button-signin.js
+-- package.json
+-- yarn.lock
```

## Main Slackbot Flow

1. A Slack user runs a slash command.
2. Slack sends the command payload to `POST /slack/command`.
3. The app verifies Slack's request signature.
4. The app responds with an ephemeral "Connect account" button.
5. The button opens `GET /auth/start?slack_user_id=...`.
6. The app generates a short-lived `state` value and redirects to the SSO
   provider.
7. The SSO provider redirects back to `GET /auth/callback`.
8. The app validates `state`, exchanges the auth code for a profile, and stores
   the `slack_user_id -> platformUserId` mapping.

## Run Locally

Install dependencies:

```sh
yarn
# or
npm install
```

Start the Slackbot:

```sh
yarn start
# or
npm start
```

Required environment variables:

```sh
BASE_URL=https://your-app.herokuapp.com
PORT=3000
SLACK_SIGNING_SECRET=...
SSO_AUTHORIZE_URL=https://platform.example.com/oauth/authorize
SSO_TOKEN_URL=https://platform.example.com/oauth/token
SSO_PROFILE_URL=https://platform.example.com/api/me
SSO_CLIENT_ID=...
SSO_CLIENT_SECRET=...
SSO_SCOPE="openid profile email"
ALLOW_UNSIGNED_SLACK_REQUESTS=false
```

The local account-linking store is written to
`data/linked-accounts.local.json`. In production, this should be replaced with
the platform database or a managed store, and any stored tokens should be
encrypted.

## Endpoints

* `POST /slack/command` - receives Slack slash command payloads.
* `GET /auth/start` - starts SSO account linking for a Slack user.
* `GET /auth/callback` - completes linking after the SSO provider redirects
  back.
* `GET /health` - health check for Heroku or uptime monitoring.

## Production Extension Points

Once a Slack user is linked to a platform account, handlers can use the mapped
platform user id to:

* Pull and display REST API data in Slack.
* Trigger platform actions from slash commands or buttons.
* Open Slack modals for structured workflows.
* Apply per-user authorization before API calls.
* Create platform accounts automatically when no matching account exists.

## Legacy Slack Automation

The `legacy/dash-button-signin.js` script is the original Slack automation from
this repo. It listens for Amazon Dash button activations and posts sign-in or
sign-out messages to Slack through an incoming webhook.

Run the legacy script:

```sh
yarn legacy:dash
```

Legacy environment variables:

```sh
IDENTITIES={"68:37:e9:6a:c2:4b":"Jason"}
SLACK_ENDPOINT=https://hooks.slack.com/services/some-url
SLACK_CHANNEL=#team-attendance
```
