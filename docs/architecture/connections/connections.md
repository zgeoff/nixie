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

A [device session](../policy/devices.md) identifies the browser to nixie. The provider, such as
Google, decides what the user can grant. After the user agrees, the browser brings back a
short-lived code. The server exchanges it for a token that allows future requests. The
[secrets service](../policy/secrets.md) keeps that token so the assistant can use the account
without seeing the token itself.

## Which browser can finish

If the action waited for approval, the browser that approved it can finish the sign-in. Otherwise
the browser that asked can finish it. The server ties a random value called state to that session
and the pending request. If the user forgets that action, nixie refuses to finish the sign-in.

The user might return to a locked browser. The return page can receive the code without connecting
the account. The user can then unlock the browser and finish. Someone who copies the return address
into another browser still lacks the session tied to the request.

## Which service gets the code

Several [tool servers](../../guides/tool-servers.md) can share a return address. The server looks up
the original request by state and checks the issuer against that provider before exchanging the
code. A missing issuer works only for a provider configured to omit it.

A sign-in code is good for one exchange. The server records that the exchange is starting before it
sends the code. If it knows the code never left, it can try again. If it loses the reply, it has to
allow for the provider having used the code already.

## When the account already exists

Google identifies the account separately from its email address. Even if the user starts a new
connection, signing in to the same account keeps its local identity and leaves it off if the user
turned it off.

For a tool server, nixie checks that the sign-in still belongs to that server when the token
arrives. If the user removed the server in the meantime, nixie discards the token. Revoking a
discarded token can revoke other access under the same grant, so nixie checks for a shared grant
before asking the provider to revoke it.
