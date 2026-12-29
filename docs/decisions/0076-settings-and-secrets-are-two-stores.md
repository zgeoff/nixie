# 0076: Settings and secrets are two stores; the secrets service hands out sealed secrets

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

Settings and secrets are two core-tier stores. Each is scoped by feature and backed by adapters, and
each write leaves an audit line. A setting is checked against a schema the feature registers, and
keeps no history or undo.

The secrets service keeps the secret values that features save for later use. A feature gets a
sealed secret in place of a value, and passes it to a fetch, a socket or a page. Only the service
opens it, at the moment the request leaves, and only for the sites the secret may go to. The service
renews each sign-in, tells the provider when a secret is removed, and scrubs every known value from
every result and reply. A sealed secret that another service made opens nothing.

Bootstrap config, meaning the data path, the root key path and the port, comes from the environment.
The distribution reads it once, before the store opens. The
[Configuration section of the features doc](../architecture/server/features.md#configuration) says
how a feature declares each value.

## Outcome

nixie can keep an
[encrypted copy of a supplied secret](../architecture/policy/actions.md#secrets-in-a-repeat) while
the action waits for approval. nixie erases the copy when the card is settled.

## Why

- One service that opens saved secrets means one place to check where a secret may go.
- A feature cannot open the value in a sealed secret. The adapter of a model provider sees a plan's
  token once as you sign in, and hands it to the secrets service in the same step.
- A sign-in that renews, and a removal that ends the secret at its provider, need the value kept in
  one place that outlives each request.
- You and the assistant change settings in a running nixie, with no file in git.

## Rejected alternatives

| Option                                                   | Why not                                                                                                                      |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| a secret leaves only in a bound fetch each holder builds | Each holder wired its own fetch per secret, so sockets, pages, renewals and telling a provider of a removal had no one home. |
| one credential store that mixes grants and addresses     | Who may use a secret and where it may go change for different reasons, so mixing them hides both.                            |
| settings in git                                          | You want git to stop being the home of your configuration.                                                                   |
