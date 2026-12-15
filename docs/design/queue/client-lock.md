# Lock a client when you step away

- **Status:** Draft for owner review
- **Work item:**
  [Lock a client when you step away](https://linear.app/zgeoff/issue/GEO-3058/lock-a-client-when-you-step-away)

You can leave a laptop on the kitchen table and lock nixie without signing out. After a period
without input, nixie locks that client for you. Use a passkey to pick up where you left off. Other
devices and background tasks carry on. With locking enabled, an idle lock leaves a connected call
running. Locking manually ends it after a warning.

## Shape

```mermaid
stateDiagram-v2
  [*] --> Checking
  Checking --> Open: Current session is unlocked
  Checking --> Checking: Offline, keep covered
  Checking --> Locked: Locked or past deadline
  Open --> Checking: Connection lost, cover immediately
  Open --> Locked: Lock now or idle deadline
  Locked --> Open: Server accepts passkey for this lock
  Open --> SignedOut: End session
  Locked --> SignedOut: End session
```

## Contracts

Extend the [signed-in client session](../../architecture/channels/auth.md). The server owns a lock
generation and the idle deadline per full browser session. Tabs sharing that session share one lock.
A standalone enrolled screen keeps its existing display session.

```ts
await client.lock(); // → { locked: true, generation: 7 }
const state = await client.lockState(); // → { locked: true, generation: 7 }
await client.unlock({ generation: 7, assertion }); // → { locked: false, generation: 8, idleUntilMs }
```

- Offer **Lock now** and a per-client idle interval after the first passkey is registered. Before
  enabling lock on a client, confirm that you can use a registered passkey there. Offer a sign-out
  and re-enrolment path when you lose access. After you enable locking and confirm the passkey,
  start the idle clock immediately.
- While open, send bounded activity updates for actual keyboard, pointer or touch input. Ignore
  streamed replies, refreshes, notifications, mouse movement and visible-page heartbeats. Reject an
  update for an old generation or one arriving after expiry.
- Lock locally immediately on request or expiry, even offline. Persist a pending manual lock until
  the server acknowledges it. Cover restored pages before rendering. Check the deadline on resume
  and before each private server operation. Cover the page on connection loss. On reconnect lift the
  cover only if the server confirms the session is open, time remains and no local lock is pending.
  Covered and locked pages send no presence heartbeats.
- Require a fresh [passkey check](../../architecture/channels/auth.md) bound to this session and
  generation for unlock. A cancelled check leaves the cover in place. A newer lock wins over an
  earlier unlock. Revoking the session always wins.
- Let a locked session check lock status, request or finish unlock and sign out. Allow only the
  active-call controls below as an exception. Refuse other private reads and commands and stop
  private streams. Clear cached views, thumbnails and page titles that could show content. Unlock by
  fetching current data again.
- Enable automatic locking separately on each client. Locking once does not enrol the client in
  automatic locking. If a connected call drops while locked, unlock before reconnecting.
- Keep notification content generic for a lock-enabled client, including while open. A preview
  delivered earlier can remain visible after you step away. Open a notification through the same
  lock check. Never put the message or caller name on the lock screen.

## Constraints

- Start covered while checking session state. Verify with two tabs, a second signed-in client,
  suspended tabs, reload, offline lock and browser history navigation.
- Keep the lock distinct from the [company setting](others-present.md). A message from the assistant
  cannot unlock the client. Locking never implies that anyone else is present.
- On a signed-in client, cover Device View too. Stop displaying the computer and release local
  control. Preserve unrelated device enrolment and all background work.
- A pending lock hides content in that browser. Until the server acknowledges it, another
  disconnected tab can only enforce its own last known deadline. Explain this limit when offline.

## Decisions

- Use a passkey to reopen a locked client. Keep the session so you can return to your place.
- Keep notification text private when the client locks.

## Designer's calls and assumptions

- **Lock after five minutes of inactivity by default.** You can set a different interval on each
  client.
- **Keep a connected call going during automatic display lock.** Leave only mute and end-call
  controls for that specific call. Manual lock ends the local call after a clear warning. Review
  this exception and the default interval in the
  [lock work item](https://linear.app/zgeoff/issue/GEO-3058/lock-a-client-when-you-step-away).
- **Keep notification previews generic while enabled.** This avoids relying on the operating system
  to retract earlier notifications at lock time.

## Builder decides

Choose the lock screen layout, how tabs communicate changes, how often to send activity and how to
preserve the return location without storing private content.

## Out of scope

Locking the operating system, locking every device together or changing when background work runs.
