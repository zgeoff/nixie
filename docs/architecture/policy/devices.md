# Browser sessions, locks and passkeys

A signed-in browser can stay connected while the user is away. A lock keeps that browser from acting
for the user until the user returns. The server enforces the lock even when a tab slept through the
deadline. Work the user already set in motion can continue.

```mermaid
stateDiagram-v2
    [*] --> Open: Sign in with a code
    Open --> Idle: Inactive too long
    Open --> Locked: User locks the browser
    Idle --> Open: Passkey
    Locked --> Open: Passkey
    Open --> Ended: Session ends
    Idle --> Ended: Session ends
    Locked --> Ended: Session ends
```

A session identifies a signed-in browser. A passkey lets the user prove their presence for a
particular purpose. The [rules](rules.md) decide when that proof is needed. A
[vault lock](secrets.md) needs something more from the passkey to open a stored value.

## Getting a browser back

Signing in consumes a code, so losing the reply could leave the browser without a session it can
use. While the code is still valid, retrying the same sign-in with the same request ID and input
recovers the session. The server gives the browser a new token, the proof that it signed in. The old
token stops working in case the first reply arrives later.

Adding a passkey gives the browser a way to prove presence in the future. A signed-in session alone
doesn't grant that power. The user can authorise another passkey with an existing one or a host code
for a personal browser. That code can add one passkey. Once it has signed in a browser, only that
session can use it to add the passkey.

## A tab that wakes up late

Suppose a laptop goes to sleep just after the user types. The time of that keystroke might reach the
server after the browser has locked. The server ignores input that arrives after the deadline. It
also ties each unlock attempt to the particular lock the user saw. If the user locks the browser
again, finishing the earlier unlock can't open it.

The server keeps the time of the last input in memory and saves it periodically. If a restart loses
the latest time, the browser can lock sooner than the user expects. The server checks the lock again
as it saves a browser [action](actions.md), so an operation that began before the deadline can still
be refused. An idle browser can still hang up a [call](../connections/calls.md). Locking by hand
ends the call itself.

A task acts on its own behalf. The session that started it explains why the task exists, but signing
out doesn't cancel it. An approved [send](sends.md) can also outlive the session that approved it.

## What a tap proves

A fresh tap confirms a particular request in that browser session. The proof includes which
operation the user chose and a fingerprint of its input. Editing the action changes what the user
needs to confirm. Unlocking the browser and adding a passkey have their own challenges.

When recent presence suffices, the server can accept an earlier tap in the same session. Using that
evidence doesn't extend its lifetime. Changing the lock, revoking the passkey or restarting the
server ends its use. An action that requires a fresh tap can't use that window.
