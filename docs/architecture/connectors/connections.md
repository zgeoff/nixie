# Connections and accounts

The user gives nixie access to a Google account through OAuth consent. The assistant uses a short ID
that stays the same on renewal, even if the email address changes. The user can turn access off and
back on. Nixie reuses the grant if it still works. When the user chooses Forget, nixie blocks access
and erases the connection locally regardless of Google's revocation outcome.

An OAuth client identifies the deployment to Google. A grant is Google's permission for that client
to act on an account. A scope is one permission within a grant.

Before editing Google connection code, trace the affected flow and check your change against the
rules below.

See [Credentials](./credentials.md) for how nixie keeps tokens out of the assistant's hands. See
[Google](./google.md) for how tools and the Gmail poll use a connection. See
[Forgetting](../core/forgetting.md) for how the erasure runner finishes a Forget and what happens to
backups.

## OAuth client

Use the deployment's own OAuth client so the nixie project stays out of the path to the user's data.
Allow at most one registered client per connector. Call the Google connections API from a valid
device session while the connections service is running with Google enabled.

Bind the redirect URI to the plain HTTPS origin that matches the registration request's Origin
header, so the browser returns to that origin even if the page origin changes later. The test build
accepts HTTP at `127.0.0.1`. Keep the client secret if an unexpired consent request uses the client
or if a connection for the client has a binding that has yet to reach `removed`. When the user
removes a client locally, nixie erases the secret and leaves Google's registration in place.

## Consent

```mermaid
flowchart LR
    Browser[User's browser] -->|Start| Request[Consent request]
    Request -->|Authorization URL| Google[Google consent]
    Google -->|Return through browser| Claim[Consent claim]
    Claim -->|Code exchange| Token[Google token endpoint]
    Token -->|Account and tokens| Settle[Connection settlement]
```

Use a registered client to start consent. Look up the request by hashing the random state the
browser returns.

When the request names no connection, the user may be adding an account. Require a passkey tap
before exchanging the code, even if the account later matches an existing connection. Bind the tap
to the hash of the state and accept a tap that the passkey window covers
([what takes a tap](../channels/auth.md#what-takes-a-tap)). Check the tap before claiming the
request, so a refusal leaves the request and its code to use again. When the window is shut, the web
client asks for the tap on a page that keeps the state and the code in the address fragment, out of
every server and log. Skip the tap when the request names a connection or the return holds an error
or no code.

Claim the request before exchanging the code so a valid return works once, even when the user denies
consent. Accept the return only from the device session that started the request and before the
request expires. The server keeps the PKCE verifier sealed so it can prove to Google that it started
the request. On retry, reuse an unused, unexpired request that still has its key. Keep that
request's deadline. Start a fresh request if the saved one is unusable.

Take account claims from the ID token received directly from Google's token endpoint. The credential
store trusts the checked connection to establish where the token came from, then checks its issuer,
audience and expiry. Keep browser input out of this trust boundary because the store relies on the
direct response in place of signature verification. Publish a connection only once you have both an
account and a refresh token. The consent sweep discards credentials abandoned before settlement.

## Account identity

Match by Google's subject, the account ID in the ID token. Hold the lock from account matching
through the write so concurrent consents cannot create duplicate connections. When renewing a
specific connection, refuse the renewal if the subject differs or Forget has started for that
connection. If consent targets no specific connection and Forget is in progress for the same
account, nixie can wait and check for a match again. If the wait expires, nixie discards the
consent.

Renew into the existing connection. Advance the version that guards credential writes (the removal
counter) so an older refresh or scope check cannot overwrite the renewed grant. Preserve earlier
address references on renewal so a saved snapshot can still resolve the address it captured.

## Status and scopes

Keep scope coverage separate from grant health. The user can grant a subset of the requested scopes
and still connect. If Google lists scopes in its token response, keep omitted scopes out of the
grant during consent because a probe can pass with a narrower grant. Later checks can clear an
API-disabled result. Keep saved scope coverage if a later check fails.

The assistant calls `connection.list` to look up accounts on demand. Show a service on an account
only when the task has a tool for that service, the task allows that account for the tool and the
account has the scopes the tool needs. Omit accounts with no such service so the assistant cannot
discover other accounts through the list.

Derive expiry from the grant's deadline even before the status watch records the transition. Allow
calls to a `failing` connection because it can recover. If the grant expires while the connection is
still in use, report `needs_consent` even if the connection was `failing`. Use previously recorded
break times when dating a break. When resolving a live connection, stop the call if the connection
needs consent or is disconnected.

Give the off switch precedence over grant health. When the user turns a connection off, keep the
grant and account so nixie can reuse the grant if it still works when the user turns the connection
back on. Turning a connection on takes a passkey tap, bound to the connection, which the passkey
window covers. Turning it off takes none, because it only takes access away
([what takes a tap](../channels/auth.md#what-takes-a-tap)). Check the switch before sending each
fetch request, even if the caller has resolved the connection. Refuse the request if the connection
is off.

## Forget and revocation

Block access to the connection as soon as the transaction that starts Forget commits. Advance the
removal counter in that transaction so a refresh that began earlier cannot restore access. Keep the
sealed token available to the revocation runner. Refuse ordinary reads of that token. Record the
revocation outcome before destroying the keys. As soon as Forget starts, hide the account and label
in settings and keep the short ID visible for progress updates.

When discarding consent, skip revocation if the account has an enabled connection because Google can
end the account's whole grant when nixie revokes a token. Continue local erasure even if Google
refuses revocation or nixie cannot tell what happened.

Skip revocation if nixie has recorded an outcome. When the connections service starts, record
`unknown` for a Forget left open without an outcome before resuming erasure. Skip sending a
revocation request on recovery because the crash could have happened before or after Google received
the request. If Google is off, wait for the connections service to start again before resuming an
open connection Forget. Report local erasure, provider revocation and backup progress separately so
the user can tell when Google has confirmed revocation.
