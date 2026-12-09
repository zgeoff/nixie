# Disconnect file-backed credentials

- **Status:** agreed
- **Related work:**
  [the file-backed credential disconnect contract](https://linear.app/zgeoff/issue/GEO-2896)

You can turn off nixie's use of a credential that your deployment supplies, then turn it back on
without changing the secret. Build this on the
[credential store](../../architecture/connectors/credentials.md) and use the
[connection status](../../architecture/connectors/connections.md) to report the change.

## Shape

```mermaid
flowchart LR
  user[User disconnects] --> store[Credential store disables the reference]
  store --> stop[Stop turns using a grant]
  stop --> replace[Replace sandboxes holding the grant]
  replace --> reconnect[User can reconnect]
```

## Contracts

- When you disconnect a file-backed credential, the store saves the disabled state by credential
  reference. The state survives a restart and applies to each binding of that reference. The store
  leaves the deployment's secret as it is.
- When disconnect starts, the store invalidates earlier handles and blocks new sends and grants for
  that reference. Recheck under the removal lock before handing off a credential for a send or a
  grant. A reconnect does not make earlier handles usable again.
- If a running turn uses a sandbox that holds a grant of the credential, nixie stops the turn. The
  assistant gets a notice about the disconnect in the next turn's context.
- When a live sandbox holds a grant of the credential, nixie replaces the sandbox to withdraw the
  grant. If a legacy deployment grant names a profile without a credential reference, treat it as a
  grant of each file-backed credential of that profile. A grant held by the sandbox host does not
  count as a deployment grant.
- If sandbox removal fails or a restart interrupts it, nixie shows the disconnect as pending and
  resumes removal. Reconnect requires approval and waits until removal finishes.

## Builder decides

- How to store the disabled state and track sandbox replacements across restarts.
