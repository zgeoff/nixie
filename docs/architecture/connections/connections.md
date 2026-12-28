# Signing in to an outside service

The user can leave nixie to sign in to Google or a tool server and come back after nixie has
restarted. The server remembers which browser started the sign-in and what it was for. A return to
the right web address alone gives nobody permission to connect an account.

```mermaid
flowchart LR
    Browser[Browser] -->|Begin| Pending[Pending sign-in]
    Pending -->|Address| Browser
    Browser --> Provider[Provider]
    Provider -->|Redirect| Return[Return page]
    Return -->|Code and state| Check[Session and provider check]
    Pending --> Check
    Check -->|Exchange code| Provider
    Provider -->|Token| Secrets[Secrets]
    Secrets -->|Reference| Feature[Feature]
```

A [device session](../policy/devices.md) identifies the browser to nixie. The outside service makes
its own decision about access. The [secrets service](../policy/secrets.md) keeps the resulting token
for the feature that asked.

## Which browser can finish

If the action waited for approval, the browser that approved it can finish the sign-in. Otherwise
the browser that asked can finish it. The server ties a random value called state to that session
and the pending request. Forgetting the action takes the pending request with it.

The return address accepts a redirect without a session because it changes nothing. It puts the
provider's answer in a URL fragment, which the browser leaves out of the next page request. The page
clears the fragment from the address and submits the answer under the browser's session. If the
browser locked in the meantime, the user can unlock it and finish.

## Which service gets the code

Several [tool servers](../../guides/tool-servers.md) can share a return address. The server looks up
the original request by state and checks the issuer against that provider before exchanging the
code. A missing issuer works only for a provider configured to omit it.

The server records that the code might have left before sending it. A failure known to have happened
before sending permits another attempt. A lost answer after sending can't give the same code another
use.

## When the account already exists

Google identifies the account separately from its email address. Even if the user starts a new
connection, signing in to the same account keeps its local identity and leaves it off if the user
turned it off.

For a tool server, nixie checks that the sign-in still belongs to that server when the token
arrives. If the user removed the server in the meantime, nixie discards the token. Revoking a
discarded token can revoke other access under the same grant, so nixie checks for a shared grant
before asking the provider to revoke it.
