# 0074: Short IDs are global, minted by the kernel

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

The kernel mints a short ID when an event first names a subject, records it in the envelope, and
keeps it through rebuilds. A short ID is a one-letter type prefix plus four characters, unique
across nixie. Start refuses two features that claim one prefix. The kernel claims `q` for questions
and `a` for actions.

You and the model share short IDs. The regular tools and the typed client translate full IDs to
short IDs and back, so a feature never sees a short ID. An erased subject's short ID resolves to
"not found". Imported short IDs keep their prefixes, and new prefixes avoid them.

## Why

- One ID names a subject everywhere: in chat, in activity and across threads.
- One place mints IDs, so no feature handles a collision.

## Rejected alternatives

| Option                                             | Why not                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| short IDs per feature, with retries on a collision | Each feature would copy the minting and the retries.                                                          |
| short IDs per thread                               | One subject would get a different ID in each thread, so an ID from one conversation means nothing in another. |
