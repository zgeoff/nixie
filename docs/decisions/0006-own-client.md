# 0006: nixie's own client handles conversation and approvals

- Date: 2026-10-08
- Updated: 2026-11-30
- Decided by: the owner
- Status: decided

## Decision

You use nixie's own web client for conversation, approvals and voice calls. The installed app is the
same client. Web push carries notices without messages or approval details.

## Why

- nixie keeps your conversation history out of chat services.
- nixie verifies approvals itself and requires a passkey for some choices.
- You can switch between conversation, approvals and calls without leaving the app.
- You can receive notices without pairing a chat account.

## Rejected alternatives

| Option                             | Why not                                                  |
| ---------------------------------- | -------------------------------------------------------- |
| Chat bot for notices               | You would have to pair a chat account.                   |
| Hosted chat app as the only client | The chat service would store the conversation history.   |
| Self-hosted Matrix                 | Matrix lacked a standard for approval buttons (2026-10). |
| nixie's client without a notifier  | You would miss notices while the client is closed.       |
