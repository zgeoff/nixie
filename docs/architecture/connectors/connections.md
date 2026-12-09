# Connections and accounts

The user gives nixie access to a Google account through OAuth consent. A connection gives that
access a short ID the assistant can use. A connection keeps its short ID when renewed, even if the
email address changes. The user can turn access off and back on, or choose Forget to erase the
connection and end the grant at Google when revocation succeeds.

An OAuth client identifies the deployment to Google. A grant is Google's permission for that client
to act on an account. A scope is one permission within a grant.

[Credentials](./credentials.md) explains how nixie keeps tokens out of the assistant's hands.
[Google](./google.md) explains how tools and the Gmail poll use a connection.
[Forgetting](../core/forgetting.md) explains how the erasure runner finishes a Forget and what
happens to backups.

## OAuth client

Use the deployment's own OAuth client so the nixie project stays out of the path to the user's data.
The connections module in `modules/connections` allows one registered client per connector at a
time. The Google connections API in `modules/api/src/connection` requires a valid device session and
a running connections service with Google enabled.

Bind the redirect URI to the plain HTTPS origin that matches the registration request's Origin
header, so a later page origin cannot move the return. The test build also accepts HTTP at
`127.0.0.1`. Keep the client secret while an unexpired consent request or a connection whose binding
has yet to reach `removed` names it. Local client removal erases the secret and leaves Google's
registration in place.

## Consent

```mermaid
flowchart LR
    Browser[User's browser] -->|Start| Request[Consent request]
    Request -->|Authorization URL| Google[Google consent]
    Google -->|Return through browser| Claim[Consent claim]
    Claim -->|Code exchange| Token[Google token endpoint]
    Token -->|Account and tokens| Settle[Connection settlement]
```

A consent needs a registered client. The browser returns a random value called state, whose hash
names the request. Claim it before exchange so a valid return works once, even when the user denies
consent. A return from another device session or after expiry cannot claim it. The server keeps the
PKCE verifier sealed so it can prove to Google that it started the request. Before replacing state
on retry, look for an unused, unexpired request with its key. The deadline stays fixed for that
request. A retry can start a fresh request if the saved one is unusable.

Take account claims from the ID token received directly from Google's token endpoint. The credential
store trusts the checked connection to establish where the token came from, then checks its issuer,
audience and expiry. Keep browser input out of this trust boundary because the store relies on the
direct response in place of signature verification. A connection needs an account and a refresh
token, so an exchange alone cannot publish a connection. The consent sweep discards credentials
abandoned before settlement.

## Account identity

Match by Google's subject, the account ID in the ID token. Serialize account matching with the write
so concurrent consents can reuse a matching connection. A renewal that names a connection refuses a
different subject or a target that Forget has taken. A consent without a target can wait for an
in-progress Forget of the same account and decide again. If the wait expires, nixie discards the
consent.

Renew into the existing connection and advance its removal counter, the version that guards
credential writes. An older refresh or scope check then cannot overwrite the renewed grant. Preserve
earlier address references on renewal so a saved snapshot can still resolve the address it captured.

## Status and scopes

Keep scope coverage separate from grant health. The user can grant a subset of the requested scopes
and still connect. A probe can pass with a narrower grant, so during consent a passing probe cannot
add an omitted scope when the token response names scopes. Later checks can clear an API-disabled
result. A failed later check leaves saved scope coverage in place.

Derive expiry from the grant's deadline, so the status watch can record a transition after readers
have already seen it. A failing connection can still take calls and recover. For a connection still
in use, grant expiry takes precedence over `failing` and produces `needs_consent`. The watch uses
earlier recorded break times when dating a break. When resolving a live connection, stop the call if
the connection needs consent or is disconnected.

The off switch takes precedence over grant health. Turning a connection off keeps its grant and
account, so turning it back on can reuse the grant as long as it still works. Bind the passkey
assertion to the direction and connection. At fetch time, read the switch again and refuse the call
if the connection is off.

## Forget and revocation

Forget makes the connection unavailable as soon as the start transaction commits. Advance the
removal counter in that transaction so a refresh that began earlier cannot restore access. Keep the
sealed token available to revocation while ordinary credential reads refuse it. Record the
revocation outcome before destroying the keys. The settings list keeps the short ID for progress
while hiding the account and label as soon as Forget starts.

Google can end the account's whole grant when a token is revoked. Skip revocation when the discard
decision finds an enabled connection for the consent's account. Local erasure proceeds even if
Google refuses revocation or nixie cannot tell what happened.

The runner skips revocation when an outcome is already recorded. When the connections service
starts, record `unknown` for a Forget left open without an outcome before resuming erasure. A crash
could have happened before or after Google received the request, so recovery skips the send in both
cases. With Google off, an open connection Forget waits for the service to start again. Report local
erasure, provider revocation and backup progress separately so local completion cannot be mistaken
for Google's confirmation.
