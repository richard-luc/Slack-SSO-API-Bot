# Slack SSO Account Linking App

This example shows how a Slack app can connect a Slack user to an existing
application account through an SSO/OAuth-style login flow.

## Flow

1. A Slack user runs a slash command.
2. Slack sends the command payload to `POST /slack/command`.
3. The app verifies Slack's request signature.
4. The app responds with an ephemeral "Connect account" button.
5. The button opens `GET /auth/start?slack_user_id=...`.
6. The app generates a one-time `state` value and redirects to the external SSO
   provider.
7. The SSO provider redirects back to `GET /auth/callback`.
8. The app validates `state`, exchanges the auth code for a profile, and stores
   the `slack_user_id -> platformUserId` mapping.

## Endpoints

* `POST /slack/command` - receives Slack slash command payloads.
* `GET /auth/start` - starts account linking for a Slack user.
* `GET /auth/callback` - completes account linking after SSO login.
* `GET /health` - simple runtime health check.

## Environment

```sh
BASE_URL=https://your-app.herokuapp.com
SLACK_SIGNING_SECRET=...
SSO_AUTHORIZE_URL=https://platform.example.com/oauth/authorize
SSO_TOKEN_URL=https://platform.example.com/oauth/token
SSO_PROFILE_URL=https://platform.example.com/api/me
SSO_CLIENT_ID=...
SSO_CLIENT_SECRET=...
SSO_SCOPE="openid profile email"
ALLOW_UNSIGNED_SLACK_REQUESTS=false
```

## Production notes

The app stores linked accounts in `data/linked-accounts.local.json` so the
mapping is easy to inspect locally. In production, this should be replaced with
the platform database or a managed store. Token storage should be encrypted,
request signing must be enabled, and the linked platform user id should be used
for future Slack commands, buttons, modal submissions, and REST API actions.
