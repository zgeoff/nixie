# 0074: Short IDs are global, minted by the kernel

- Date: 2026-12-17
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Outcome

The kernel still mints global short IDs. The assistant's tools and scripts translate them to stored
IDs and back.

The implementation differs from the decision on one point: the typed client doesn't translate IDs.
When an operation takes a stored ID, pass the client the one from the matching list or read result.
[The event log](../architecture/platform/event-log.md#what-an-event-holds) describes both paths.

## Decision at the time

The kernel mints a short ID when an event first names a subject, records it in the envelope, and
keeps it through rebuilds. Every short ID is unique across nixie. A newly minted one is a
three-letter type prefix, an underscore and 4 base-36 characters, such as `msg_3k9a`. An imported
one can have the underscore or omit it. Start refuses a prefix that isn't three lowercase letters,
and two kinds of subject that claim one prefix. The kernel claims `act` for actions and `qst` for
questions. [Features and operations](../architecture/server/features.md#operations) explains why the
prefixes have to differ.

You and the model share short IDs. The plan at the time was for both the regular tools and the typed
client to translate stored IDs to short IDs and back, so that a feature wouldn't handle short IDs. A
feature may look one up itself when the model wrote it inside text that nixie stores as written,
such as a script. An erased subject's short ID resolves to "not found". Lookup takes the whole
string.

## Why

- One ID names a subject everywhere: in chat, in activity and across threads.
- One place mints IDs, so no feature handles a collision.
- Three letters cost a few characters, but they make IDs that read well wherever they show, and a
  reader can tell a message from a note by its ID.
- The underscore keeps the kind apart from the random part.

## Rejected alternatives

| Option                                             | Why not                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| short IDs per feature, with retries on a collision | Each feature would copy the minting and the retries.                                                          |
| short IDs per thread                               | One subject would get a different ID in each thread, so an ID from one conversation means nothing in another. |
| a one-letter prefix, such as `m3k9a`               | One letter runs out at 26 kinds, and v1 has more.                                                             |
| several kinds sharing one letter                   | An ID would no longer name its kind.                                                                          |
| a two-letter prefix                                | It reads less well than three letters.                                                                        |
| no prefix                                          | An ID would give no hint of what it names.                                                                    |
| no separator, such as `msg3k9a`                    | The kind blurs into the random part.                                                                          |
