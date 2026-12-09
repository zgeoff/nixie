# Disconnect file-backed credentials

- **Status:** agreed
- **Related work:** [the admin page's connection switches](https://linear.app/zgeoff/issue/GEO-2876)

You can turn a file-backed credential off and back on without changing the secret. Extend the
[credential store](../../architecture/connectors/credentials.md) and report file-backed disconnects
using the
[status shown for Google connections](../../architecture/connectors/connections.md#status-and-scopes).

## Shape

```mermaid
flowchart LR
  user[User disconnects] --> store[Credential store disables the reference]
  store --> stop[Stop turns whose sandboxes hold the grant]
  stop --> replace[Replace sandboxes holding the grant]
  replace --> reconnect[User can reconnect]
```

## Contracts

```ts
interface CredentialStore {
  disconnect(binding: BindingRef<'file'>): Promise<void>;
  reconnect(binding: BindingRef<'file'>): Promise<void>;
}
```

- When you disconnect a file-backed credential, the store saves the disabled state by credential
  reference. The state survives a restart and applies to each binding of that reference. The store
  leaves the deployment's secret as it is.
- When disconnect starts, the store invalidates earlier handles and blocks new sends and grants for
  that reference. Before handing off a credential for a send or a grant, take the lock used to
  disable the reference and recheck whether the reference is disabled. Earlier handles stay invalid
  after reconnect.
- If a running turn uses a sandbox that holds a grant of the credential, nixie stops the turn. The
  assistant gets a notice about the disconnect in the next turn's context.
- When a live sandbox holds a grant of the credential, nixie replaces the sandbox to withdraw the
  grant. Include older grants without a reference when they can be traced to the profile's
  file-backed model credential. Exclude grants held by the sandbox host when identifying deployment
  grants.
- If sandbox removal fails or a restart interrupts it, nixie shows the disconnect as pending and
  resumes removal. After removal finishes, require an explicit action to reconnect and check that
  action.

## Builder decides

- How to store the disabled state and track sandbox replacements across restarts.
