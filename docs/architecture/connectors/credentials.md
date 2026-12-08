# Credentials and the vault

nixie keeps its secrets on the server, and adds each one to a request where the request leaves for
its service. The model and the guest programs in sandboxes work with IDs and placeholders, so a
model that is tricked into repeating a credential has none to repeat. A secret comes from the
deployment's secrets file, or from a value the user stores through the client.

The credential store hands each credential to one of three paths, and each path limits where the
value may go. Scans of what tools and services return cut out the secrets each scan is given, as a
second guard behind the paths.

```mermaid
flowchart LR
  file[secrets file] --> store[credential store]
  stored[stored values in the key store] --> store
  store --> fetcher[fetcher on the server]
  store --> grant[grant to imp's broker]
  host[key the sandbox host holds] -.-> grant
  vault[vault] --> fill[sign-in broker]
  store --> fill
  fetcher --> service[outside service]
  grant --> service
  fill --> computer[assistant's computer] --> service
```

The credential store reads a credential's value and hands it to a path. The clients that start with
the server, such as imp's and the coding service's, read their own tokens from the secrets file
instead, outside the three paths. imp's broker runs on the sandbox host and adds a key to a guest's
model calls. A config key for a credential holds a reference, never the value: `deployment:<name>`
for an entry of the secrets file, and `stored:<name>` for a model key the user stored. A binding is
the store's handle on one credential and one spec, which lists the origins the value may reach and
where the value goes in a request. A vault entry is an account the assistant may sign in to, or a
card, whose secret the user stored. An own value is any secret nixie holds as its own, which the
scans look for.

[The database](../core/database.md) owns the key store. [Forgetting](../core/forgetting.md) owns the
erasure runner and the sealing of record text. [Sandboxes](sandboxes.md) owns imp, the sandbox host,
with its grants and the cleanup of broker secrets. [Connections](connections.md) owns connections,
consent and revocation at the provider. [Outbound requests](outbound-requests.md) owns the address
checks and the fetch and computer tools' scans. [Approvals](../policy/approvals.md) owns passkey
taps.

## The secrets file

The server decrypts the secrets file with sops once, at start, and keeps the plaintext in its own
memory. Never write the plaintext to a tmpfs, an environment variable or a Compose secret, because
other processes can read it there. A sops failure or a schema error names the file or the entry, and
never carries sops's output or the value, so a start log holds no secret.

A misspelled top-level key stops the start, because the top level has a strict schema. Names inside
a group, such as the model credentials or the settings, are free, so a misspelled entry there shows
only when a reference to it fails. The deployment key wraps every key in the key store, and nixie
derives its fingerprint key from it, so a deployment that loses the deployment key loses every
sealed value.

A reference to a missing entry of the secrets file stops the start, and the error names the
reference, with two exceptions:

- A missing model entry means the sandbox host holds the key, as
  [Grants and placeholders](#grants-and-placeholders) explains.
- A missing speech credential logs a warning, and the server starts with no speech, so a call
  refuses to start.

Settings hold values the server needs in the clear, such as the user's name when the config points
at a setting for it, so a scan leaves settings out unless its filter names them. Read a setting that
is a secret, such as the private key for push notifications, as a secret setting, or register it as
a credential. Either adds it to every scan whatever the filter's groups and minimum length. Read it
before any part starts, because a scan that ran earlier would have missed it.

## Values the user stores

A model key the user stores, an OAuth client's secret, a connection's refresh token and each vault
entry's secret each have a key of their own in the key store, wrapped by the deployment key. A vault
secret sits in the key store itself, and the others leave their ciphertext in `nixie.db` beside the
key's ID. Either way, deleting the key destroys the value in the database, and in each backup once
the backups drop their copy. A connection's access token stays in memory and is never stored, so
after a restart the next use refreshes it. A connection that is backing off, waiting for consent or
holding no refresh token gets no refresh, so its next use fails.

A write marks a key ID, then makes the key, before the row that holds the ID commits. A start sweeps
each marked key that no row names, except that the connections' sweep spares a key that an
unfinished refresh or a write in flight holds, and the vault's sweep runs only while the vault is
on. Keep that order in a new kind of stored value: a key written after its row would leave a row
that opens nothing after a crash, and a key with no mark would stay in the key store for good. A
replaced value gets a new key, and the old key goes after the new row commits, so a crash between
the two leaves the old key for the sweep.

The user and the records see a stored value only by its keyed fingerprint, a short HMAC under the
fingerprint key, which shows nothing of the value. It is 8 hex characters, so two values can share
one, and a matching fingerprint does not prove the value is unchanged.

## Bindings and the removal counter

A caller registers a credential with its spec, and gets a binding. The store copies and freezes the
spec, so a caller that changes its object afterwards cannot widen the origins. A stored credential
carries a removal counter, which only grows, and its binding carries the counter's value when it was
made. A removal advances the counter in the transaction that removes the credential, so every
binding made before it refuses from then on.

A fetch of a stored credential checks the counter again at the handoff, under a lock per credential
that a removal also takes, so a removal that lands before the handoff makes the send refuse, even
after the value was read. A removal that lands after the handoff aborts the request, until the fetch
returns. A grant of a stored model key reads the value with no binding, so the counter never guards
it. Read a stored value only through the store, and keep no copy of it in a caller, because a copy
escapes both the counter and the lock.

## The fetcher

The fetcher is the path for a credential that the server itself sends, such as a search key or a
connection's OAuth token. It adds the value on the server where the spec places it, such as a header
or the URL path. The fetcher refuses a request before anything is sent when:

- its origin is not one the caller passed, and the caller may pass only origins in the spec;
- it is not https, unless it goes to the deployment's own service, or, in a test build, to a paired
  server on loopback;
- it sets the credential's header, or `Authorization`, `Proxy-Authorization` or `Cookie`, because
  only nixie sets an identity;
- its URL, or a redirect it follows, holds a user name or a password;
- for a credential with an OAuth provider, it goes to `/oauth2` or a path under it on any host, or
  to the provider's token, revoke or consent host, so no tool can mint or revoke a token with a
  connection's credential. A provider with a protected resource, such as an MCP server, keeps only
  the `/oauth2` path refusal, because its hosts guard that resource themselves.

The fetcher checks the address of every hop, a redirect included, as
[outbound requests](outbound-requests.md) describes. It drops the credential for the rest of the
chain once a redirect leaves the origin, even for another origin the caller allowed. A caller that
turns redirects off gets the redirect itself, and the fetcher never checks its target.

The fetcher cuts the value, in each encoding it knows, out of the response's headers, body and
status text, out of each event of a stream the caller allowed, and out of an error's message, so a
service that echoes the credential hands the caller a marker in its place. A header whose name holds
the value goes whole, because its name cannot carry the marker.

For a connection, the fetcher refreshes a token that is due when it is used, unless the connection
is backing off, waits for consent or holds no refresh token, and on a 401 it refreshes once, and
retries once when the refresh saved a token. A refresh runs one at a time per credential and removal
counter. It writes a record before it sends, and a start that finds such a record with no outcome
marks the connection as needing the user's consent, unless the connection has since been removed, or
the record's removal counter shows it was made again, because the provider may have issued a token
that nixie never saved.

A WebSocket opens under the fetcher's origin and address checks, only over `wss` and with no
redirect, and takes only a credential from the secrets file.

## Grants and placeholders

A model call from a guest in an imp goes out through imp's broker. The guest's environment holds a
placeholder where the model runtime reads the key, and the broker swaps in the key, in the grant's
header, on requests to the profile's host, so the guest and the model that runs in it never hold the
key. [Sandboxes](sandboxes.md) owns the grant inside imp, and
[the model gateway](../policy/model-gateway.md) owns a grant that goes through the gateway.

The broker keeps each secret under a name, and nixie leaves a secret that already exists under a
name as it is. The store picks a grant's name in one of 2 ways:

- For a key nixie holds, from the secrets file or a stored key, the name is a keyed digest of the
  profile, the header, the host and the value, so a rotated key gets a new name. The grant's record
  holds the reference and the fingerprint, never the value.
- For a key the sandbox host holds, the name is a digest of the profile, the header and the host
  alone, and nixie sends no value, so the host rotates the key in place under that name. The grant
  fails unless the broker holds a secret under that name before the grant.

A profile whose `stored:<name>` key is missing fails, and never falls back to a key the host holds,
because the user chose that key on purpose. The session runner caches a grant by profile and the
stored key's fingerprint, so a replaced key gets a fresh grant at the next step unless its short
fingerprint matches the old key's.

## The vault

An entry's label and secret sit in the key store, while its username and origins sit in the clear,
because a page and a rule need them. The model passes an entry's account ID from `account.list`, and
no tool returns an entry's secret.

The account tools that sign in, sign up and rotate a password run as actions, and their brokers put
the secret into the page. The sign-in broker checks that the entry is still the version the user
approved, reads the secret through the store under the entry's removal counter, and sends it in a
fill frame to the assistant's computer, and nothing logs the frame. The computer types the secret
only into a tab still at the expected page whose form submits to an origin the fill allows, and
while the fill runs it refuses a request that carries a vault secret to an origin that is none of
its entry's.

A sign-up or a rotate makes the password on the server. A sign-up writes the pending entry before
the fill frame, so a crash after the site took the password still leaves the entry that holds it. A
rotate saves the new password only after the site reports the change, so a crash between the two
leaves the entry on the old password.

The vault guard keeps entry secrets out of what the model reads. It dots each secret out of the
results of the account tools, the computer tool and the web fetch tool's pages, and out of the page
dumps of failed fills, and the computer tool asks it to refuse a URL that carries a secret, other
than a card's security code, to an origin that is none of the entry's. The guard reads the entries
each time it runs, so a forgotten entry drops out and a new one joins at once. It covers unlocked
entries and the locked secrets an attempt holds open, and does nothing while the vault is off. Vault
secrets are not [own values](#what-keeps-a-credential-from-the-model), so only the guard and the
fill tools, which cut the passwords they held from their own results, remove them.

The user sees an entry's secret only on a device, through a reveal that takes a fresh passkey tap,
even while a passkey window is open. A reveal that reads a secret records the device. A forget runs
through the [erasure runner](../core/forgetting.md). It marks the entry forgotten first, so a reveal
then shows `[secret removed]`, and while the vault is on it waits under the store's lock for each
fill and reveal in flight on the entry before it deletes the keys.

## The lock

A locked entry's secret is sealed under a key that the server does not hold at rest, so a copy of
the database and the key store taken while the entry is locked opens nothing. Each entry key is
sealed to the vault's one lock public key. The lock private key exists only as one copy for each
enrolled passkey, which the web client wraps under the PRF output that the passkey derives during a
tap, and one recovery copy under a recovery code. To open an entry, the web client opens the lock
private key with a tap and then the entry key, and the server counts the key only once it opens the
entry's sealed secret.

An entry locked in an older form wraps its key for each of its passkeys, so the recovery code cannot
open it. When one of its passkeys that holds a live lock copy opens it, nixie can move it onto the
lock key pair, and an entry whose move is put off stays in the older form.

The server holds an opened key only in memory, and nothing writes it to a disk or a log. A reveal
holds it for its one read. For a sign-in or a rotate on a locked entry, the key that the approval's
tap opened waits a short lifetime for its attempt, so an attempt that comes later, such as after the
task pauses, waits for a fresh tap. An attempt that claims the key holds it open, and the vault
guard scans for that secret, until the attempt ends or a forget ends it.

These rules keep a locked secret recoverable:

- A lock takes no tap, because it only takes access away, except a lock that finds no lock key pair,
  which taps to set it up. An unlock, a reveal, a new secret and a forget of a locked entry each
  take a fresh tap bound to that entry.
- nixie refuses to revoke a passkey that holds the only live copy of a locked entry's key, or the
  vault's last lock copy while an entry is sealed to the lock key pair, because after it nothing
  could open the entry, or only the recovery code could.
- nixie refuses a setup that would replace the vault's only lock copy, because nothing could repair
  a replacement that fails to open.
- While the vault is off, nixie refuses to revoke a passkey that holds a lock copy or a copy of a
  live entry's key, because nothing runs that could remove its copies.

## What keeps a credential from the model

The own-value set is the one live set of the secrets nixie holds as its own. It holds every value of
the secrets file, each stored key from its first read or write in this process, and each
connection's tokens from the exchange, refresh or move that last gave nixie them, so a refresh token
saved before a restart joins only when nixie next loads it. A removal takes its values out. Each
scan reads the set each time it runs, never a copy made at start, through a filter of groups and a
minimum length, which treats settings as [the secrets file](#the-secrets-file) says. Add a new kind
of secret to the set where you load or change it, because a value missing from the set passes every
scan.

Three places scan for own values:

- The tool-call recorder cuts the own values it is given out of a tool's result before the result is
  written, and leaves a marker so the model sees that something was cut.
- The fetch and computer tools refuse a request that carries an own value from the groups in their
  config, as [outbound requests](outbound-requests.md) describes.
- The turn-input log, when the deployment turns it on, drops a captured body that holds an own value
  from the web fetch tool's default groups and minimum length, even when the deployment changes that
  tool's config.

Keep each value out of the guest and the model on the paths above, and never rely on a scan to catch
it. A change that hands a value to a guest or puts it in a tool's input breaks the design even when
a scan would catch the echo.
