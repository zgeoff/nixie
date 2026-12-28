# Browser sessions, locks and passkeys

A signed-in browser can stay connected while the user is away. A lock keeps that browser from acting
for the user until the user returns. The server enforces the lock even when a tab slept through the
deadline. Work the user already set in motion can continue.

```mermaid
stateDiagram-v2
    [*] --> Open: Sign in with a code
    Open --> Idle: Input deadline passes
    Open --> Locked: User locks the browser
    Idle --> Open: Passkey
    Locked --> Open: Passkey
    Open --> Ended: Session ends
    Idle --> Ended: Session ends
    Locked --> Ended: Session ends
```

A session identifies a signed-in device. A passkey lets the user prove their presence for a
particular purpose. The [rules](rules.md) decide when that proof is needed. A
[vault lock](secrets.md) needs something more from the passkey to open a stored value.

## Getting a browser back

Signing in consumes a code, so losing the reply could leave the browser without a session it can
use. While the code is still valid, retrying the same sign-in with the same request ID and input
recovers the session. The server replaces the token in case the first reply arrives later. The two
replies can't leave two usable tokens.

Adding a passkey gives the browser a way to prove presence in the future. A signed-in session alone
doesn't grant that power. The user can authorise another passkey with an existing one or a host code
for a personal browser. That code can add one passkey. Once it has signed in a browser, only that
session can use it to add the passkey.

## A tab that wakes up late

Each change of lock has a number. Input from a tab counts only while the browser is open and the
number still matches. A delayed input can't push a deadline back after it passes. An unlock that
began before the user locked the browser again can't open the newer lock.

The server keeps recent input in memory and periodically records it. A restart can therefore bring
the deadline forward. The server checks the lock again in the write that commits a browser
[action](actions.md), so an operation that began before the deadline can still be refused. The
standard distribution lets an idle browser end a call. Locking by hand ends the call itself.

A task acts on its own behalf. The session that started it explains why the task exists, but signing
out doesn't cancel it. An approved [send](sends.md) can also outlive the session that approved it.

## What a tap proves

A fresh tap for an action answers a challenge for that session, operation and digest of the input.
Editing the action changes what the user needs to confirm. Unlocking the browser and adding a
passkey have their own challenges.

When recent presence suffices, the server can accept an earlier tap in the same session. Using that
evidence doesn't extend its lifetime. Changing the lock, revoking the passkey or restarting the
server ends its use. An action that requires a fresh tap can't use that window.
