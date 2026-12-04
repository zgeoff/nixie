# The vault

The vault holds the passwords of the accounts that the assistant signs in to, each sealed so that
only the server can open it. The user adds, changes, lists, reveals and forgets entries from the web
client, and sorts entries into groups that [rules](../policy/rules.md) can name. The vault module
owns the entries, the groups and their API calls. The credential store reads an entry's secret
through the vault's backend, and the erasure runner forgets an entry.

Read this doc before you change the vault module, its API calls or the vault screen. Read
[the credential store](credentials.md) for the store that holds the backend, and
[passkeys](../policy/passkeys.md) for the checks that guard each call.

The vault is the `vault` feature. With no `vault` section in the deployment config, every `vault.*`
call answers `FEATURE_OFF`, and a passkey challenge for a vault check answers it too. The config
schema refuses a `vault` section without a `computer` section. The `vault` feature ID,
`listFeaturesOn` and the part declaration follow
[feature switches](../deployment/server.md#feature-switches).

```yaml
# deployment config. Absent: the vault is off.
vault:
  default_group: nix # the group a deployment starts with; "default" when left out
  pending_notice_after: 7d
  dumps_kept: 50
```

The server validates `pending_notice_after` and `dumps_kept` and holds them for the sign-in design
in [accounts and sign-in](../../design/queue/accounts.md). Only `default_group` changes what the
vault does.

## What the vault stores

An entry is a password with a label, one or more exact origins, an optional username and a group.
The plain fields sit in two projections of the `vault.*` records, and the sealed values sit in a
table that no projection builds:

| Table           | Holds                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------- |
| `vault_groups`  | one row per live group: its random ID, its name and a default flag                          |
| `vault_entries` | one row per entry: its IDs, kind, group, origins, username, version, state, removal counter |
| `vault_sealed`  | the sealed label and the sealed password, by key ID                                         |

The label and the password each get a random key in the key store, and the entry's record names only
the two key IDs. The server seals each value with AES-GCM under its key and binds the key ID and the
column into the sealed bytes, so a value copied under another key fails to open. No event record,
projection row or log line holds a label or a password. A write that does not commit removes the
keys it made, and a changed password removes its old key after the change commits.

An entry's `account` is a short ID from `createShortID`, the only ID that a call or the model reads.
The contract has a `card` kind, and `vault.add` refuses it with `WALLET_OFF` while nixie has no
wallet.

## Groups

A deployment starts with one group, named by `default_group`. The server writes it as a
`vault.group_added` record and a `vault.group_default_set` record when no group row exists. A group
name is 1 to 32 lowercase letters, digits and hyphens, unique among live groups.

- An entry added with no group lands in the default group.
- The default group cannot be removed: `GROUP_IS_DEFAULT`.
- A group that holds any entry cannot be removed, a forgotten entry included: `GROUP_NOT_EMPTY`.
- A group removed and added again under the same name gets a new ID.

## The calls

The calls are on the `vault` router of the API contract, and a signed-in client's full session makes
them.

| Call                      | Does                                                    | Passkey check   |
| ------------------------- | ------------------------------------------------------- | --------------- |
| `vault.add`               | adds a password entry and returns its `account`         | `vault_write`   |
| `vault.update`            | changes an entry's group, its password or both          | `vault_write`   |
| `vault.forget`            | forgets an entry through the erasure runner             | `vault_write`   |
| `vault.list`              | lists each entry with its label, group and state        | none            |
| `vault.reveal`            | returns an entry's password and writes `vault.revealed` | `locked_answer` |
| `vault.groups.list`       | lists the groups with their entry counts                | none            |
| `vault.groups.add`        | adds a group                                            | `vault_write`   |
| `vault.groups.remove`     | removes an empty group that is not the default          | `vault_write`   |
| `vault.groups.setDefault` | makes a group the default                               | `vault_write`   |

A forgotten entry lists with no label, and `vault.reveal` returns `[secret removed]` for it.

### The write check

A `vault_write` check binds to the request. The client asks for a challenge with the request it will
send, and the server computes the binding: the SHA-256 of the request's canonical JSON, in which the
label and the password are replaced by an HMAC under a server key. The server stores that digest and
never the request, so a record of a used tap gives no way to test a guess at a password without the
key. An assertion for one request does not cover another. A write with no assertion, and no window
that covers it, refuses with `PASSKEY_REQUIRED`.

### The reveal check

`vault.reveal` takes the `locked_answer` check, which is in `alwaysAskKinds`. An open window never
covers it, so each reveal needs a fresh tap. The server writes `vault.revealed` with the device and
never the password.

## The credential store backend

The vault is a backend of the [credential store](credentials.md). The store calls the backend at the
first vault credential, so the server can build the store before the log starts. A vault binding
carries the entry's removal counter, as a database binding does.

- `reveal(binding, device)` reads the secret under the entry's lock. It checks the removal counter
  before the read and again before it hands the secret off. A removed secret reads as
  `[secret removed]`, never as an error.
- `fill(binding, hand)` makes the same checks and refuses with `CredentialRemovedError` when the
  entry is forgotten. It is the call that the sign-in design's broker makes.
- A forget waits on the same lock before it removes the keys, so a removal lands before the secret
  is read or after it was handed off.

## Forgetting an entry

`vault.forget` runs through the erasure runner as the `vault_entry` kind. The start transaction
captures the label key and the password key, and the `vault_entries` projection folds
`erasure.started` of that kind: it marks the entry `forgotten`, advances its removal counter and
raises its version. A rebuild from the records therefore keeps the entry forgotten. The runner then
waits on the entry's lock, removes both keys and deletes the sealed rows. It registers the erasable
whether or not the vault is on, so a start that crashed finishes after a restart. The entry's row
stays, with its origins and username, in the state `forgotten`.

## Rules

A rule can hold `vaultGroups`, a list of group IDs. A rule that names it matches only a call whose
`entryGroup` is one of them, and a call on no entry matches no such rule. Removing `vaultGroups`
from an allow widens it, so the widening check asks for it.

## The vault screen

The web client's vault page lists the entries, adds one, changes an entry's group or password,
reveals a password after a fresh tap, forgets an entry after a confirm, and manages the groups. The
page keeps a revealed password in component state, never in the query cache, and drops it on Hide. A
form that takes a password reads its fields when it sends, so the mutation cache never holds one.
The nav entry shows only while the `vault` feature is on.
