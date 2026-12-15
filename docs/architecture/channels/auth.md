# Devices, sign-in and passkeys

The user signs a client in with an enrolment code. The user can enrol the client for a full session
or limit it to a device session for one screen. A passkey confirms a protected operation within a
session. The user can revoke a browser's session and keep using the same passkey from another
client.

```mermaid
flowchart LR
    Host["Host"] --> Code["Enrolment code"]
    Full["Full session"] --> Code
    Code --> Full
    Code --> Screen["Device session"]
    Full --> Check["Protected operation"]
    Passkey["Passkey"] -->|"Signed proof"| Check
```

A session is the server's record of an enrolled client. The client presents a secret token to use
the session. A passkey is a WebAuthn credential whose private key stays with the authenticator,
which verifies the user and signs a challenge from nixie.

See the [client API](./api.md) for how requests carry credentials and
[approvals](../policy/approvals.md) for which decisions require a passkey.

## Enrolment codes

At startup, the server issues a full-session code if there is no live full session, even if a device
session is live. The user can issue more codes over the local host socket or from a live full
session. The caller chooses the new session's access when issuing the code, and the API stores that
scope with the code.

Claim the code and create the session in one write transaction so concurrent claims can create at
most one session. The API stores hashes of codes and session tokens, so retrying a lost response
means replacing the returned secret. To retry enrolment, send the same client action ID, code,
device name and token delivery method. If the code has yet to expire and the session is still
unrevoked, the API replaces that session's token. The caller can retry code issuance from the same
session to replace an unused, unexpired code and keep its scope and expiry.

## Client sessions and screens

The API owns the session identity in SQLite. For an enrolled client, the server refuses a revoked or
idle session even if the browser still has its cookie. Ordinary authenticated calls refresh last use
at a limited rate. While the screen listens, the server refreshes last use through the screen stream
only for a device session with a live token.

The device subsystem owns the screen record and its short ID. When devices are enabled, create the
screen record and session in the same transaction. Update or remove an existing record in the
transaction that relabels or revokes its session. When devices are off, the client API refuses
requests for device codes and claims for new device sessions, including claims for codes issued on
the host. When the user re-enables devices, the server removes records for revoked sessions and
refreshes stale labels on existing records at startup. A client that enrolled for a full session
while devices were off can register a screen later under the same session identity.

Keep session-authenticated screen access tied to the session identity. Allow only named RPCs from
device sessions and admit them only to the screen branch of the shared live feed. In handlers that
require a screen, resolve it from the caller's identity so the caller cannot select another screen.
If the caller has a full session and no screen record, require them to register a screen first.

When the user signs out, the server revokes the session and clears the cookie if the client used
one. The user can revoke another client session from a full session. When a client requests an
enrolment code or revokes a session by ID, recheck inside the write transaction that the caller's
session is still live so a revocation that commits after authentication can still stop the write.
The server watches the log for revocation of the caller's session while a client feed is open. The
server ends an open screen feed when a revocation removes its screen.

## Browser lock

The user can lock a full session from any tab. Every tab in that session shares the lock, while
other sessions and enrolled screens keep working. If the user locks the browser while offline, the
browser covers the page and retries the lock on reconnect. Another disconnected tab can enforce only
its last known deadline.

The user can turn on automatic locking with a passkey. Only keyboard, pointer or touch input extends
the server's deadline. Keep notifications generic even while the user works, because a preview can
stay on screen after the browser locks.

When the browser locks, the server closes private streams and refuses private requests. The user can
still check the lock, sign out or unlock with a fresh passkey check. Bind the check to the session
and lock generation so a later lock cancels a pending unlock. After an automatic lock, the user can
still mute or end a connected call. If the user locks the browser manually, the browser warns the
user before ending the call.

## Passkey registration

Register passkeys only from an HTTPS origin with a domain name. While any credentials are live,
register passkeys only from the origin of those credentials. Passkeys share a WebAuthn user handle,
the identifier for the user at that site, so a credential registered from one full session can
answer a challenge from another.

Authorize registration with the host's one-use registration code or an assertion from a live
passkey. Require the host code before issuing registration options when there is no live passkey.
The API keeps that code's hash in memory, replaces it when the host issues another, and consumes the
code when authorizing registration options. Bind the options to the session that requested them, set
an expiry, and clear them on restart. Keep the final check in the write transaction so registration
can still fail if the authorizing passkey was revoked, the origin changed or the credential limit
was reached. The server returns the stored result for a matching registration retry from a supported
origin.

A new passkey can verify an operation without holding a vault key. To add a wrapped copy of the
vault's lock key during registration, require the authorizing passkey to hold a usable copy when the
user taps and still qualify when the vault saves the new copy. The vault binds the copy to the
verified credential and checks that the lock key pair still matches, so an intervening key change
cannot attach a stale copy. [Credentials](../connectors/credentials.md)

## Passkey checks and revocation

The browser asks the authenticator for an assertion, a signed response to a challenge. The API binds
the challenge to the requesting session and the operation's passkey check. Consume the challenge on
the requesting session's first verification attempt, even if verification fails or the write rolls
back. Verification requires a live credential, a valid signature, user verification, and a match for
the stored origin and its hostname, the relying party ID. If either the stored or reported signature
counter is nonzero, the reported counter must exceed the stored one.

Record a verified assertion in the write transaction and open a short window for that session only
after commit, so a rollback leaves neither the record nor a new window. A browser lock check opens
no window for other operations. Reuse the window only for eligible requests that omit an assertion
and only while the passkey that opened it remains live. Reusing the window leaves its expiry in
place and records no new tap. Require a fresh assertion for passkey-authorized registration, client
passkey revocation, browser unlock, changes to automatic locking and the vault's `locked_answer`
checks.

### What takes a tap

Ask for a tap to confirm that the user is at the device when someone with a stolen session could
reveal or destroy a secret, widen what nixie may do, turn on a connection, unlock the browser,
change automatic locking or manage passkeys. Everything else runs with no tap.

| Takes               | Changes                                                                                                                                                                                                                                                                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A tap or the window | Approving an always-ask proposal, a widened rule or a raised budget; unblocking a place; turning a connection on; finishing the sign-in of a new connection; setting a model key; forgetting an unlocked vault entry; moving a vault entry to a widened group                                                                                                |
| A fresh tap         | Unlocking the browser or changing automatic locking, revealing a secret; unlocking an entry; a new secret on a locked entry; forgetting a locked entry; setting up the vault lock key or replacing its recovery code; registering a passkey with a passkey, or revoking one from the browser; the host registers with its code and revokes with no assertion |
| No tap              | Adding a password or a card; a new secret on an unlocked entry; adding or removing a vault group; setting the default group; moving an entry to any other group; turning a connection off; marking a place known; blocking a place                                                                                                                           |

A move widens an entry's group when an in-force allow rule covers some call on the entry in the new
group that it misses in the current group. That holds when the rule names the new group and not the
current one, or when one of its except blocks names the current group and not the new one. A rule
that names no group covers every group, an except block that names a group and nothing else takes
that group out of the rule, and a rule past its expiry covers none. The vault checks this again
inside the write, so a move that needed no tap when the call arrived still refuses when the rules or
the entry's group changed before the write. The tap for a move binds to the update, with a keyed
digest in place of the secret.

The user can revoke a passkey from the browser using that same passkey, or from the host without an
assertion. Refuse revocation from either caller when the vault still needs the passkey to open a
locked secret. When the vault is off, refuse to revoke a passkey that still holds a lock copy or a
key copy for an entry that has yet to be forgotten. Keep the vault's release in the revocation
transaction and destroy the released key material after commit. Reject future assertions from the
revoked credential and invalidate any windows it opened. List revoked credentials until a full
reset, and keep live passkeys through the reset.
