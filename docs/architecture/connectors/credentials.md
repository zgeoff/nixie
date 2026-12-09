# Credentials

The assistant can use a connected service or sign in to a website without reading the credential.
Connectors send bound credentials through the credential store, the sandbox broker authenticates
model requests, and the vault supplies passwords and card details to checked browser fills. The
connector sender scrubs credentials it recognises in responses because a service can repeat what it
received.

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
store uses encrypted refresh tokens and client secrets from the connections backend. Give a
connector a bound sender so the code that builds the tool result can work without the secret.

The connector's sender can narrow the binding's origins. It refuses requests and followed redirects
outside those origins, URLs with a username or password, and caller-supplied reserved headers. A
sender that inserts a secret in a header or path stops inserting it at the first redirect to a
different origin, even if a later redirect returns to the original origin. An OAuth API sender
refuses the reserved `/oauth2` path, and the store uses a separate sender with redirects disabled
for token exchange, refresh and revocation. A WebSocket opener accepts a file credential on a secure
handshake and refuses redirects.

An OAuth binding carries the credential's removal counter. Keep the final counter check and the
request handoff under the same lock, so a removal during address lookup prevents the send. When the
user removes a credential, the store aborts tracked calls and prevents an earlier refresh from
saving tokens to the reconnected account. After a crash, the store requires consent again for a
refresh with no result if a token remains and the removal counter still matches the refresh record,
because the provider may have replaced the token nixie saved.

## Model credentials

The server reads its model credentials from the secrets file or an encrypted database entry and
registers them with the sandbox broker. If the model section of the secrets file lacks a referenced
deployment credential, the broker must already hold it. If the database lacks a referenced
credential, nixie refuses the grant. The guest uses a placeholder, so its configuration can name the
permitted route without carrying the value. The broker attaches the value for that route.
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
after approving other vault writes. [Forgetting](../core/forgetting.md)

## Browser fills and returned secrets

For a password fill, the vault uses the tab's origin and address as reported by the browser. The
vault checks the allowed tab origin when preparing the fill and the approved entry version when
handing off the password. The page can change after approval, so the browser guest checks the live
page and refuses stale controls and cross-origin password form actions before filling. A card fill
can use payment frames whose origins the user has allowed for that card. Keep plaintext in the
private fill call. The credential store refuses vault bindings for HTTP fetches.

For sign-up, save the generated password in a pending entry before filling the form. If the browser
stops answering after the fill starts, keep the entry because the site may already have taken the
password. The vault can remove the entry when the refusal establishes that the computer never
started the fill call or the guest filled no field.

The connector sender scrubs recognised forms of the credential from responses and transport errors,
including values split across chunks of a stream event. Before saving and returning results, the
tool recorder scrubs secret values registered with the server. The vault guard scrubs known values
from the computer and web fetch results it handles. It rejects scanned browser URLs that carry a
known password outside its allowed origins. During a fill, the request scanner skips checking for
the fill's secrets at permitted destinations and checks for the password or card number elsewhere.
Keep the fill's own redaction on reports and dumps, because the vault guard can read a locked secret
only while a call holds its key open.
