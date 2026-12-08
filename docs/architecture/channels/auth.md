# Devices, sign-in and passkeys

nixie works for one person, so nobody signs in to nixie with an account or a password. A browser or
a screen signs in once, by claiming a one-time enrolment code, and gets a session: a random token
that lets it make calls until the session is revoked or sits unused too long. A code comes from the
host's control socket, from a live full session, or from the server's own log at a start with no
live full session, so whoever can reach the host, its log or a signed-in browser can add a session.
For the calls a stolen session could misuse, a passkey adds a tap on the user's own device, and the
server binds each tap to one session and one check.

Each session has a scope. A full session passes the scope check on every call, and still needs a tap
for each call a passkey gates. A device session belongs to the devices feature: a screen that shows
what nixie sends it, and that can make only the calls a screen needs. The host's control socket is
the Unix socket that the `nixie` command on the host talks to, and a call through it needs no
session. A tap is one passkey assertion: the user unlocks a passkey with a fingerprint, a face or a
PIN, and the passkey signs a challenge the server issued. A client sends a client action ID with a
change, so the server can answer a retry of that change with the first result.

[The API](./api.md) owns the client header, which credential a call's cookie or bearer token
supplies, and the path every call takes into the server. [Approvals](../policy/approvals.md) owns
which answers need a tap and what a tap on an answer binds.
[Credentials](../connectors/credentials.md) owns the vault, which can keep a copy of its lock key
under a passkey and can refuse the revoke of a passkey.

## Enrolment codes

The server stores only the hash of an enrolment code, and a code makes at most one session, until it
lapses minutes after it was issued. A code carries the scope of the session it makes, so a code
issued for a screen never makes a full session. A code stays claimable until it lapses, even after
the session that issued it is revoked. A retry of an API issue, while its code is unused and
unexpired, replaces that code with a fresh one of the same scope and lapse time, so the first code
stops working.

These issue a code:

- `nixie enrol-code` on the host, and `nixie enrol-code device` for a device session.
- A live full session, through the API.
- The server, at each start while no full session is live. It writes the code in plain text to its
  log output, so the user can sign in the first browser without a command, and anyone who reads that
  log can sign in too.

A first claim refuses a device code while the devices feature is off. The API also refuses to issue
one then, but `nixie enrol-code device` doesn't check.

Claiming a code writes the session and marks the code used in one write transaction, so 2 browsers
racing for one code get one session between them. A retry with the same client action ID and input,
while the code is unexpired and the session not revoked, gets the same session with a fresh token,
because the server never stored the first token. Each retry replaces the token, so only the token
from the last retry to commit works, whether or not its answer reached the browser.

## Sessions

The server stores only the SHA-256 hash of a session token, with no salt, because a salt guards
against a table of likely inputs, and a random token is in no such table. A copy of the database
therefore holds no working token.

A session is live until it is revoked, or until it goes unused past the idle limit. A lapse leaves
the session unrevoked, so a full session can still revoke it. A call that verifies a token moves the
session's last seen time when that time is older than a set interval, but a check that only reads
whether a session is live moves nothing, so a session that only holds a socket open still lapses. A
screen's open device stream is the exception: it moves its session's last seen time on a timer, so a
screen that only listens never lapses.

When the token check refuses a token that belongs to no live session, it writes an
`identity.refused` record at most once per refusal interval for each session. Every token that
matches no session shares one refusal key, so a stranger sending fresh random tokens writes one
record per interval, and no record holds a token.

A read-only token is the one credential that is not a session: the deployment config lists its hash,
and only the config revokes it. It can make only the calls that read the conversation and the tasks,
writes nothing, not even a last seen time, and never lapses.

These ask again inside their own write transaction whether the caller's session is live, so a revoke
that commits after the call verified its token still stops the write: issuing a code, a revoke of
another session, adding or revoking a passkey, and an admin passkey check and the admin change after
it. Give the same check to each new write that a stolen session could misuse.

## Device sessions

A device session can make only the calls on a fixed list in the API, the ones a screen needs to
follow its device, report what it shows, read page data and images, read or change its screen
capability, and sign out. The API refuses every other path to a device session before the call
reaches its handler, so a call that a later release adds stays closed to screens until someone lists
it. List a path only when a screen needs it, because a screen sits in a shared room. The live
stream's path is on the list and also carries the conversation, so its handler refuses a device
session the conversation stream.

The API reads the scope only of a live session, so a screen whose session has ended can claim a new
code while it still sends its old cookie.

The devices feature keeps a device row for each session, through hooks that run in the transaction
that enrols, renames or revokes the session. A session that lapses keeps its row. A feature that is
off adds no hook, so when the devices feature starts again it removes the rows of sessions revoked
meanwhile and copies each session's current label, but adds no row for a session that enrolled
meanwhile. Such a session's screen adds its own row when it next registers.

A screen loads each page in a sandboxed frame with an opaque origin, so the page can't act as the
screen's session. The API ignores any session on the frame's paths, and answers the frame and its
images by the ticket in the path alone, only while that ticket names the content on screen. Approved
package files take neither a ticket nor a session.

## Revocation and sign-out

A live full session can revoke any client session, its own included. The host has no command that
revokes a session, so only a signed-in device can cut off a lost one.

A revoke of a session not yet revoked writes a `session.revoked` record and runs each feature's
revoke hook in one transaction, and closes the session's tap window before that transaction commits,
so a stolen session can't use a tap the user made before the revoke. A revoke that then rolls back
leaves the session live with its window shut. A revoke of a session already revoked writes no second
record and answers with the first revoke's time. Each open stream ends when it sees the revoke
itself: a screen's device stream when its device row goes, the conversation stream when it reads the
revoke record, and the watch socket on its timer when its subscription misses the record. Give each
new stream its own way to see a revoke.

A sign-out is a revoke of the caller's own session, after each feature's sign-out hook has run
outside the revoke's transaction, so a hook's effect stands even when the revoke fails. The calls
feature uses it to hang up a call the session carries, so the call can't block the next one until it
times out.

## Passkeys

Every passkey belongs to the one user, so all passkeys share one user handle. The server asks for a
discoverable credential with user verification and sends no list of allowed credentials, so the
browser and the user choose the passkey. The one exception is the web client setting up a vault copy
for one passkey, which asks the browser for that passkey alone.

A tap passes only when the signature checks out against the challenge, the origin and the RP ID the
passkey registered with, and the passkey reports that it verified the user. Its signature counter
must grow, unless both the stored count and the new one are 0, as a synced passkey reports. A
revoked passkey keeps its row, and its credential never passes a tap again.

The server keeps pending challenges, pending registration options, tap windows and the current host
passkey code in memory only. Each stops working a set time after it was made, and a restart discards
all of them, so a client starts an interrupted step again.

### Registration

A new passkey needs one of these:

- A host passkey code, from `nixie passkey-code`. The first passkey always needs one. The server
  keeps only the code's hash, and only one code at a time, so a second code replaces the first. The
  code works once and lapses within minutes.
- A tap of a live passkey on a challenge for adding a passkey.

A host code works even while passkeys are live, so a live full session on the accepted origin can
add a passkey with no tap, given a code from the host. The server checks the origin and the cap
before it takes the code, so a refusal for either leaves the code unused, but the final check can
still refuse after the code is spent. A session that asks for options again replaces its pending
ones, so the first challenge stops working. A retry of a registration that succeeded gets the stored
passkey ID before any check of the pending options, so it succeeds after they are gone.

The final check runs inside the write transaction that adds the passkey, so a revoke of the allowing
passkey that commits first stops the registration. It checks that the session is live, the origin
matches every live passkey, the user handle matches every stored passkey, the cap holds, no live
passkey holds the credential, and the passkey that allowed it is still live. The database also
refuses a credential that a revoked passkey held.

nixie registers a passkey only from an `https` origin with a domain name, because WebAuthn takes no
IP address as the RP ID, and refuses `http`, `localhost` included. Every live passkey shares one
origin, so a move to another domain needs every passkey revoked first, and the vault can refuse a
revoke, as [Revoking a passkey](#revoking-a-passkey) says.

A tap that adds a passkey can also give the new passkey a copy of the vault's lock key, as
[credentials](../connectors/credentials.md) explains. A passkey added with a host code gets none.

### Challenges and assertions

A client asks for a challenge for one check, such as an answer to a proposal. The server derives the
challenge from random bytes, the session's ID and the check's binding in one canonical form. A
binding names what the tap allows: the kind of check and its target, and for some checks the request
itself. A check can bind only its operation and target, such as the model key's slot without the new
key. The vault binds a keyed digest in place of any secret or label in a request, so no secret and
no label sits in memory or in a record. A vault binding can still name the account or lock key
details beside the digest.

Each path that a tap gates calls the one passkey check inside a write transaction, with the binding
of the change it is about to make. The admin page is the exception: its check commits in a
transaction of its own before the change. The check refuses an assertion on a challenge that another
session asked for, that has lapsed, or whose binding differs from the call's. A check by the session
that asked removes the challenge, passed or failed, once it can read the challenge from the
assertion, so a refused assertion needs a fresh challenge. A check by another session leaves it in
place, so another session can't spend it. When a path's own check beside the assertion refuses, such
as the key that opens a vault entry, the passkey check writes nothing.

A passed tap writes a `passkey.used` record that holds the binding, as evidence of what the check
passed. The record leaves out the text of a place the user adds, because a later forget must reach
that text.

### The tap window

A passed tap opens a window for the session that tapped, for a length the settings give. While the
window is open, a check that would need a tap passes with no assertion and writes no `passkey.used`
record. The window opens only once the tap's transaction commits, so a change that rolls back opens
no new window and leaves an open one as it was. An admin change runs after its check commits, so a
failed admin change can still leave a window open. A second tap restarts the window, and a check
that the window covers leaves its close time alone, so the window never outlasts its length after
the last tap. Another session still asks.

A window covers nothing in these cases:

- The check always takes a tap: adding a passkey, revoking one, and each vault check on a locked
  entry or the lock key, such as revealing a secret, unlocking or forgetting a locked entry, putting
  a new secret on one, or setting up the lock key or its recovery code. Someone who picks up an
  unlocked device inside a window still can't add a passkey, remove one, or read a secret. To make a
  new kind of check always take a tap, add it to the always-ask list in the API's passkey code.
- The passkey that opened the window has been revoked since.
- The session has signed out or has been revoked.

### Revoking a passkey

A session revokes a passkey with a tap on a challenge for that revoke, from any live passkey, the
revoked one included. A retry by the same live session, with the same client action ID and passkey,
gets the first result with no tap. `nixie passkeys revoke <passkey_id>` on the host revokes one with
no tap.

Both paths ask the vault first, as [credentials](../connectors/credentials.md) explains. The vault
refuses the revoke of a passkey that holds the last live copy of a key a secret needs, even when a
recovery code could open the secret. While the vault is off, it refuses the revoke of any passkey
that holds a lock copy or a copy of a key of an entry not yet forgotten, because nothing then runs
that could remove the copy's key. A revoke that the vault allows releases the passkey's copies in
its transaction, and the vault destroys their keys only once the revoke commits. The revoke marks
each key it releases, so when the process stops between the commit and the destroy, the vault's
sweep at its next start destroys them.

## What a full reset keeps

A [full reset](../core/event-log.md) keeps each live session, the device rows and each live passkey,
so the user stays signed in and keeps their passkeys. It drops each session that was revoked or had
lapsed, each pending enrolment code and stored retry result, and each revoked passkey. It clears
what each device showed or saved, because the records that named it are gone.
