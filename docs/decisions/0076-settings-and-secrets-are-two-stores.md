# 0076: Settings and secrets are two feature-scoped stores; secrets leave only in a bound fetch

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

Settings and secrets are two core-tier stores. Each is scoped by feature, checked against a schema
the feature registers, and backed by adapters. Neither keeps history or undo, and each write leaves
an audit line. A secret is replaced only against the version read.

A secret value leaves the secrets store only inside a bound fetch: a request that attaches the
secret and scrubs the reply. Each binding names the origins, methods and placement the secret may
reach. nixie scrubs every known secret value from every tool result and reply. The vault is a
feature on top of secrets, and the sandbox broker calls the bound fetch like any holder.

Bootstrap config, meaning the data path, the root key path and the port, comes from a file or the
environment.

## Why

- One sender of secrets means one place to check where a secret may go.
- A holder never sees a value, so its code can't leak one.
- You and the assistant change settings in a running nixie, with no file in git.

## Rejected alternatives

| Option                                               | Why not                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| one credential store that mixes grants and addresses | Who may use a secret and where it may go change for different reasons, so mixing them hides both. |
| settings in git                                      | You want git to stop being the home of your configuration.                                        |
