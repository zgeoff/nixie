# Devices, sign-in and passkeys

The user signs a client in with an enrolment code. The code grants either a full session or a device
session limited to one screen. A passkey confirms a protected operation within a session. The user
can revoke a browser's session and keep using the same passkey from another client.

```mermaid
flowchart LR
    Host["Host"] --> Code["Enrolment code"]
    Full["Full session"] --> Code
    Code --> Full
    Code --> Screen["Device session"]
    Full --> Check["Protected operation"]
    Passkey["Passkey"] -->|"Signed proof"| Check
```

A session is the server's record of an enrolled client. The client presents a secret session token
to use it. A passkey is a WebAuthn credential whose private key stays with the authenticator, which
verifies the user and signs a challenge from nixie.

The [client API](./api.md) describes how requests carry their credentials.
[Approvals](../policy/approvals.md) describes which decisions call for a passkey.

## Enrolment codes

At startup, the server issues a full-session code if there is no live full session, even if a device
session is live. The user can issue more codes over the local host socket or from a live full
session. The API stores the scope with the code, so the caller who issues it decides the new
session's access.

Keep code use and session creation in one write transaction in `modules/api/src/enrolment/`, so
concurrent claims can create at most one session. The API stores hashes of codes and session tokens,
so retrying a lost response means replacing the returned secret. An enrolment retry needs the same
client action ID and matching code, device name and token delivery. Before the code expires, that
retry replaces the previous token for the same unrevoked session. The issuing session can retry
issuance to replace an unused, unexpired code and keep its scope and expiry.

## Client sessions and screens

The API owns the session identity in SQLite. For an enrolled client, the server refuses a revoked or
idle session even if the browser still has its cookie. Ordinary authenticated calls refresh last use
at a limited rate. A screen stream refreshes last use for a device session with a live token while
the screen listens. Holding a screen stream open does not refresh a full session's last use.

The device module in `modules/devices/src/` owns the screen record and its short ID. With devices
enabled, fresh enrolment creates the record in the same transaction as the session, and session
relabelling and revocation update or remove existing records in their own transactions. When devices
are off, the client API refuses code requests with device scope, and fresh device claims fail even
for codes issued on the host. When devices return, startup removes records for revoked sessions and
refreshes stale labels on existing records. A full session that enrolled while devices were off can
register its screen later under the same identity.

Keep session-authenticated screen access tied to the session identity. Device sessions can make only
named RPCs, and the shared live feed admits them only on its screen branch. Handlers that require a
screen resolve it from the caller's identity, so the caller cannot select another screen. A full
client with no screen record must register before using those handlers.

Signing out revokes the session on the server and clears the cookie for a cookie caller. The user
can revoke another client session from a full session. Keep the caller's liveness check inside the
write transactions for client code issuance and `sessions.revoke`, so a revocation that commits
after request authentication can still stop the write. An open client feed watches for the caller's
revocation in the log. An open screen feed ends when revocation removes its screen.

## Passkey registration

Passkey registration in `modules/api/src/passkey/` requires an HTTPS origin with a domain name. Live
credentials pin registration to that origin. Passkeys share a WebAuthn user handle, the identifier
for the user at that site, so a credential registered from one full session can answer a challenge
from another.

The host's one-use registration code and an assertion from a live passkey are separate ways to
authorize a registration. Issuing registration options without a live passkey requires the host
code. The API keeps that code's hash in memory, replaces it when the host issues another, and
consumes the code when authorizing registration options. Those options belong to the asking session
and expire, and a restart clears them. Keep the final check in the write transaction so a revoked
authorizing passkey, an origin change or a filled credential limit can still stop a pending
registration. The server returns the stored result for a matching registration retry from a
supported origin.

A new passkey can verify an operation without holding a vault key. For registration to carry a
wrapped copy of the vault's lock key, the authorizing passkey must hold a usable copy when it taps
and still qualify when the new copy is saved. The vault binds the copy to the verified credential
and checks that the lock key pair still matches, so an intervening key change cannot attach a stale
copy. [Credentials](../connectors/credentials.md)

## Passkey checks and revocation

The browser in `apps/web/src/passkey/` asks the authenticator for an assertion, its signed response
to a challenge. The API binds the challenge to the asking session and the operation's passkey check.
The verifier consumes a matching session challenge even if verification fails or the write rolls
back. Verification requires a live credential, a valid signature, user verification, and a match for
the stored origin and its hostname, the relying party ID. If either the stored or reported signature
counter is nonzero, the reported counter must exceed the stored one.

The shared check records a passed assertion in the write transaction and opens a short window for
that session after commit, so a rollback leaves neither the record nor a new window. An eligible
operation can reuse the window while its opening passkey remains live, without extending the window
or recording another tap. The shared check uses the window only when the request omits an assertion.
The window cannot cover passkey-authorized registration, client passkey revocation or the vault's
`locked_answer` checks.

Browser revocation can use the passkey being retired. The host can revoke without an assertion. Both
paths refuse revocation when the vault still depends on that passkey to open a locked secret. When
the vault is off, its guard keeps passkeys that still hold a lock copy or a key copy for an entry
that has not been forgotten. Keep the vault's release in the revocation transaction and destroy the
released key material after commit. Revocation invalidates future assertions and windows opened by
that credential. Revoked credentials stay listed until a full reset, which keeps live passkeys.
