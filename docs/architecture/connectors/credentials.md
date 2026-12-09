# Credentials

The assistant can use a connected service or sign in to a website without reading the credential.
Connectors send bound credentials through the credential store, the sandbox broker authenticates
model requests, and the vault supplies passwords and card details to checked browser fills. The
connector sender scrubs known echoes from responses, because a service can repeat what it received.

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

A binding ties a credential reference to the origins and authentication method a connector uses. An
origin is the scheme, host and port. A grant lets the sandbox broker use a named secret for a
sandbox's permitted requests.

[Connections](./connections.md) covers consent and revocation.
[Outbound requests](./outbound-requests.md) covers address checks and pinning.
[Sandboxes](./sandboxes.md) covers grants and the guest boundary.

## Connector credentials

The server decrypts its deployment secrets with SOPS at startup and keeps the decrypted file
contents in memory. The credential store in `modules/credentials` resolves configured names from
that file. For OAuth, it uses encrypted refresh tokens and client secrets held by the connections
backend in `modules/connections`. Give a connector a bound sender so the code that builds the tool
result can work without the secret.

The connector's sender can narrow the binding's origins. It refuses requests and followed redirects
outside those origins, URLs with a username or password, and caller-supplied reserved headers. A
sender that inserts a secret in a header or path stops inserting it on the first origin change, even
if a later hop returns to the original site. An OAuth API sender refuses the reserved `/oauth2`
path, and the store uses a separate sender with redirects disabled for token exchange, refresh and
revocation. A WebSocket opener accepts a file credential on a secure handshake and refuses
redirects.

An OAuth binding carries the credential's removal counter. Keep the final counter check and the
request handoff under the same lock, so a removal during address lookup prevents the send. Removal
aborts tracked calls and bars an old refresh from saving into a reconnected account. After a crash,
the store requires consent again for a refresh with no result if a token remains and the removal
counter still matches the refresh record, because the provider may have replaced the token nixie
saved.

## Model credentials

The server reads its model credentials from the secrets file or an encrypted database entry and
registers them with the sandbox broker. A deployment reference missing from the model section of the
secrets file requires a credential the broker already holds. A missing database entry fails the
grant. The guest uses a placeholder, so its configuration can name the permitted route without
carrying the value. The broker attaches the value for that route.
[Model gateway](../policy/model-gateway.md)

## Vault entries

The vault in `modules/vault` exposes account IDs and metadata to the assistant. It keeps secrets
behind key references, so records can track an entry without holding its password or card details.
An unlocked entry opens with the deployment key. Locking replaces that copy with a secret encrypted
under an entry key, which the vault seals to its public key. To lock an entry, the server requires a
stored copy of the private key for a live passkey. On revocation, the server protects the last live
passkey copy recorded for a live locked entry, including entries with individually wrapped keys.
While the vault is off, it blocks revocation of passkeys with stored copies that it cannot remove.

The user can reveal a secret through the client API with a fresh passkey tap bound to that reveal.
For an entry sealed to the vault's public key, the web client uses the tap to open the private key
and returns the entry key with the assertion. The server refuses an entry key that cannot decrypt
the secret. For an entry wrapped directly for passkeys, the server instead uses the matching passkey
output to open its copy. For a locked fill, the server keeps the opened key in memory for the
action's attempt, so a saved approval alone cannot open the entry after a restart or once the key
expires.

Forgetting invalidates old bindings, so a fill cannot start with the removed credential, and waits
for outstanding secret handoffs before destroying the entry's keys. A locked entry requires a fresh
tap bound to the forget even when the user has recently approved other vault writes.
[Forgetting](../core/forgetting.md)

## Browser fills and returned secrets

For a password fill, the vault uses the tab's origin and address as reported by the browser. The
vault checks the allowed tab origin when preparing the fill and the approved entry version when
handing off the password. The page can change after approval, so the browser guest in
`guests/computer` checks the live page and refuses stale controls and cross-origin password form
actions before filling. A card fill can use payment frames whose origins the user has allowed for
that card. Keep plaintext in the private fill call. The credential store refuses vault bindings for
HTTP fetches.

Sign-up saves the generated password in a pending entry before the fill. If the browser stops
answering after the fill starts, keep the entry because the site may already have taken the
password. The vault can remove the entry when the refusal establishes that the fill was unsent or
wrote no field.

The connector sender scrubs recognised forms of the credential from responses and transport errors,
including values split across chunks of a stream event. The tool recorder also scrubs values
registered in the server's live set before saving and returning results. The vault guard scrubs
known values from the computer and web fetch results it handles. It rejects scanned browser URLs
that carry a known password outside its allowed origins. During a fill, the request scanner exempts
the fill's secrets at permitted destinations and checks for the password or card number elsewhere.
Keep the fill's own redaction on reports and dumps, because the vault guard can read a locked secret
only while a call holds its key open.
