# 0006: nixie's own client holds the conversation, and the installed app carries only pushes

- Date: 2026-10-08
- Updated: 2026-11-30
- Status: decided

## Decision

nixie's own client holds the conversation, the approvals and voice. The installed web app carries
only a web push notice with no content, such as "nixie has 3 things for you.", and a link that opens
the client. No chat app carries nixie's messages or approvals.

## Why

- **Storage stays home.** The model provider processes each turn, which nixie cannot avoid without a
  local model. A chat channel adds storage: a chat app keeps the history of a bot chat on its
  servers. The principle "Your data stays home" forbids that storage, not the processing.
- **Approvals are strongest in nixie's own client.** A chat account compromise cannot press a button
  in it, and a passkey can tie an approval to you.
- **One app holds conversation, approvals and voice,** instead of a chat channel, an approval page
  and a voice client as 3 pieces.
- **A web push notice needs no account and no bot.** The installed app subscribes to its browser
  vendor's push service, so nixie needs no pairing step and no third-party credential, and the push
  service carries a payload that holds a count and a link.

## Rejected alternatives

| Option                                   | Why not                                                                                                                                         |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| a chat bot as the notifier               | It needs a pairing step and a third-party credential, and keeps its history on the chat app's servers.                                          |
| a chat app as the full channel           | It meets every tier 1 need with the least work, and keeps your whole history on the chat app's servers.                                         |
| self-hosted Matrix                       | It keeps messages home and gives the strongest sender check, but has no buttons, and streaming through edits hits Synapse's default rate limit. |
| nixie's own client with no push notifier | It keeps everything home, and pushes reach you only when the client's own notifications do.                                                     |

## Consequences

- A chat app as a full channel stays possible as an opt-in for a context where you accept the
  storage.

## Changes

- 2026-11-30: the push notifier moved from a chat bot to web push to the installed app.
