# 0006: nixie's own client handles conversation and approvals

- Date: 2026-10-08
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Decision

Use nixie's web client for conversation, approvals and optional voice calls. You can install the
same client as an app. If you enable web push, notices include the questions on waiting cards, the
names of due reminders and messages from the assistant.

See the
[web client architecture](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/channels/web-client.md).

## Why

- nixie keeps your conversation history out of chat services.
- nixie verifies approvals itself and requires a passkey for some choices.
- You can chat and approve in one app. If you enable voice, you can make calls there too.
- You can get push notices without a chat account.

## Rejected alternatives

| Option                            | Why not                                                                                                                 |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Telegram bot for notices          | You must start a chat with the bot.                                                                                     |
| Telegram as the only client       | Telegram would store your conversation history.                                                                         |
| Self-hosted Matrix                | Matrix lacked a standard for approval buttons (2026-10).                                                                |
| nixie's client without a notifier | You would miss notices while the client is closed.                                                                      |
| Show only a count                 | On 2026-12-29 the user chose to read what needs attention on the lock screen and accepted that others might see it too. |
