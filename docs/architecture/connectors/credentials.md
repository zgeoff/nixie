# Credentials

The assistant can use a connected service or sign in to a website without reading the credential.
Connectors can send requests with bound credentials through the credential store. The sandbox broker
authenticates model requests. The vault supplies passwords and card details for browser fills that
pass the checks. The connector sender scrubs credentials it recognises in responses because a
service can repeat what it received.

```mermaid
flowchart LR
    A["Assistant chooses a tool or account"] --> F["Connector sender"]
    A --> V["Vault fill"]
    S["Credential store"] -->|Key or access token| F
    F -->|Authenticated request| O["Outside API"]
    S -->|Password or card details| V
    V -->|Private browser call| B["Website form"]
    S -->|Model key, when nixie holds it| G["Sandbox broker"]
    M["Model client in sandbox"] -->|Request with placeholder| G
    G -->|Authenticated request| P["Model endpoint"]
```

Before changing connector authentication, model access from a sandbox, or browser fills, trace the
request in the diagram and code. Before changing vault entries, check the rules for locking,
revealing, and removing them. Preserve the limits on where nixie can use credentials and what nixie
can return.

A binding ties a credential reference to the origins and authentication method a connector uses. An
origin is the scheme, host and port. A grant lets the sandbox broker use a named secret for a
sandbox's permitted requests.

See [Connections](./connections.md) for consent and revocation. See
[Outbound requests](./outbound-requests.md) for address checks and pinning. See
[Sandboxes](./sandboxes.md) for grants and the guest boundary.

## Connector credentials

The server decrypts its deployment secrets with SOPS at startup and keeps the decrypted file
contents in memory. The credential store looks up configured names in that file. For OAuth, the
store uses credentials encrypted by the connections backend. Give a connector a bound sender so the
code that builds the tool result can work without the secret.

The connector's sender can narrow the binding's origins. It refuses requests and followed redirects
outside those origins, URLs with a username or password, and caller-supplied reserved headers. A
sender that inserts a secret in a header or path stops inserting it at the first redirect to a
different origin, even if a later redirect returns to the original origin. An OAuth API sender
refuses the reserved `/oauth2` path, and the store uses a separate sender with redirects disabled
for token exchange, refresh and revocation. A WebSocket opener accepts a file credential on a secure
handshake and refuses redirects.

An OAuth binding carries the credential's removal counter. Keep the final counter check and the
OAuth API request handoff under the same lock, so a removal during address lookup prevents the send.
When the user removes a credential, abort tracked calls and prevent an earlier refresh from saving
tokens to the reconnected account. After a crash, require consent again for a refresh with no result
if a token remains and any recorded counter matches the current one, because the provider may have
replaced the token nixie saved.

## Model credentials

The server registers broker credentials it reads from the secrets file or an encrypted database
entry. If the model section of the secrets file lacks a referenced deployment credential, the broker
must already hold that credential. If the database lacks a referenced credential, nixie refuses the
grant. In the guest configuration, use a placeholder so the guest can name the permitted route
without holding the credential value. The broker attaches the value for that route.

Stage a deployment credential in the broker under the name that nixie builds from the profile's
credential reference, header and host: `nixie-model-` and the first 19 hex characters of the sha256
of the three, joined by newlines. Profiles that share all three share one secret and one grant.

nixie also accepts a secret under the name built the same way from the profile's ID, the header and
the host, one per profile, as earlier releases named it. nixie uses the shared name when impd holds
a secret under it that nixie's impd token may grant. Otherwise nixie uses the per-profile name when
impd holds that one and the token may grant it. A deployment staged under per-profile names keeps
working with no step from you. A shared secret takes effect only once the token can grant it. When
impd holds neither, nixie refuses the grant.

A ChatGPT plan profile (one with `planLogin` on the `openai-responses` API) keeps only the
per-profile name, because its secret is the key of its own route
([`build-host-held-name.ts`](../../../modules/credentials/src/grant/build-host-held-name.ts)).
[Model gateway](../policy/model-gateway.md)

## Vault entries

The vault exposes account IDs and metadata to the assistant. It keeps secrets behind key references,
so records can track an entry without holding its password or card details. The vault opens an
unlocked entry with the deployment key. When the user locks an entry, the vault replaces the copy
encrypted with the deployment key with one encrypted using an entry key. The vault seals the entry
key to its public key. To lock an entry, the server requires a stored copy of the private key for a
live passkey. On revocation, the server protects the last live passkey copy recorded for a live
locked entry, including entries with individually wrapped keys. While the vault is off, it blocks
revocation of passkeys with stored copies that it cannot remove.

The user can reveal a secret through the client API with a fresh passkey tap bound to that reveal.
For an entry sealed to the vault's public key, the web client uses the tap to open the private key
and returns the entry key with the assertion. The server refuses an entry key that cannot decrypt
the secret. For an entry wrapped directly for passkeys, the server uses the matching passkey output
to open its copy. When filling from a locked entry, the server keeps the opened key in memory for
that attempt, so a saved approval alone cannot open the entry after a restart or after the key
expires.

When the user forgets an entry, the vault invalidates old bindings so fills cannot start with the
removed credential. The vault waits for any secret handoffs in progress before destroying the
entry's keys. To forget a locked entry, the user must tap a passkey again for that request, even
while the passkey window is open. Forgetting an unlocked entry takes a tap that the window covers.
Adding an entry and a new secret on an unlocked entry take no tap, and a move to another group takes
one only when it widens an allow rule ([what takes a tap](../channels/auth.md#what-takes-a-tap)).
[Forgetting](../core/forgetting.md)

## Browser fills and returned secrets

For a password fill, the vault uses the tab's origin and address as reported by the browser. When
preparing a fill from an existing password entry, the vault checks the tab's origin against the
entry and checks the approved version at handoff. Before filling, check the live page in the browser
guest and refuse stale controls and cross-origin password form actions because the page can change
after approval. A card fill can use payment frames. Keep plaintext in the private fill call. The
credential store refuses vault bindings for HTTP fetches.

For sign-up, save the generated password in a pending entry before filling the form. If the browser
stops answering after the fill starts, keep the entry because the site may already have taken the
password. The vault can remove the entry when the refusal establishes that the computer never
started the fill call or the guest filled no field.

The connector sender scrubs recognised forms of the credential from responses and transport errors,
including values split across chunks of a stream event. It scrubs the exact credential it sent, of
any length.

Every settled result passes the tool recorder's scrub before the model reads it. The scrub cuts the
values registered with the server and the secrets of the vault, including the locked secrets that a
running call holds open. A fresh fetch and a re-read of a stored page therefore give the same text.
One builder makes the forms of each value: as written, percent-encoded, base64 at each alignment,
and escaped for HTML and for JSON. A card code matches only where no digit sits beside it. A card
number or code that a tool returns as a JSON number is cut too. The scrub leaves a card code in the
bytes of a picture that nixie encoded, because compressed bytes hold its 3 or 4 digits by chance,
and a cut there leaves a picture that never decodes. It still cuts the code from a file that nixie
stores as it came, whose metadata can hold it as text. A mask names what it hid, such as
`[vault password removed: A3]`, with the entry's short ID.

Two kinds of result are scrubbed earlier as well, because they leave the recorder's reach before it
sees them:

- The computer connector puts a queued computer call's result into the action's outcome. It reads
  the refusal code that decides whether the action retries, then cuts the vault's secrets from the
  result.
- Web fetch and the computer connector each split a page they store into parts, and the recorder
  can't see a value split across 2 parts. Each cuts the vault's secrets and the server's values from
  the whole page before the split, in its text, its URL and each link's target. No stored page or
  link holds a secret, so following a link whose URL carried one requests the URL with the mask in
  it.

The `web_fetch.secret_own_value_min_chars` setting is the one minimum length for the recorder's
scrub, the page scrub and the URL checks. They never match a text value shorter than it, because a
letter or two would cut most of any text. A card number and a card code ignore the minimum, and so
does the connector sender. The vault saves a password shorter than the minimum, and says that nixie
can't redact it when the user saves it and in the account list. The vault can't read a locked
password's length, so the account list says so for each locked entry.

The vault guard rejects scanned browser URLs that carry a known password outside the password's
allowed origins. During a password fill, have the request scanner skip checks for the fill's secrets
at permitted destinations and check for the password elsewhere. Keep the fill's own scrub on
reports, dumps and the stored copy of a page, because the vault guard can read a locked secret only
while a call holds its key open.
