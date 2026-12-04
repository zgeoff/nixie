# The vault

The vault holds the passwords of the accounts that the assistant signs in to, each sealed so that
only the server can open it. The user adds, changes, lists, reveals and forgets entries from the web
client, and sorts entries into groups that [rules](../policy/rules.md) can name. The assistant signs
in to an entry's site in its browser without seeing the password. The vault module owns the entries,
the groups, their API calls and the `account.*` tools. The credential store reads an entry's secret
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

The server validates `pending_notice_after` and `dumps_kept` and holds them for the sign-up design
in [accounts and sign-in](../../design/queue/accounts.md). Only `default_group` changes what the
vault does.

## What the vault stores

An entry is a password with a label, one or more exact origins, an optional username and a group.
The plain fields sit in two projections of the `vault.*` records, and a third table marks keys that
a write is about to remove:

| Table             | Holds                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------- |
| `vault_groups`    | one row per live group: its random ID, its short ID, its name and a default flag            |
| `vault_entries`   | one row per entry: its IDs, kind, group, origins, username, version, state, removal counter |
| `vault_key_marks` | the key IDs that a write made or is about to remove                                         |

The label and the password each get a random key ID, and the entry's record names only the two key
IDs. The key store holds each value itself: the server packs the value with its key ID and its
column, wraps the bytes with the deployment key, and saves them under the key ID. A value copied
under another key ID or column fails to open. The database holds no copy of a label or a password,
so a forget that deletes the two key store rows destroys both for good. No event record, projection
row or log line holds either.

A write marks each key it makes before it makes it, and the transaction that commits the entry
clears those marks. A write that does not commit, or that throws, removes its keys. A changed
password marks its old key in the same transaction, and removes it after the commit. A stop in the
middle leaves a mark, and the vault removes each mark and its key at the next start, before any
write.

An entry's `account` is a short ID from `createShortID`, the only ID that a call or the model reads.
The contract has a `card` kind in the shape of the wallet design, with a number, an expiry and a
code and no origin or username. `vault.add` refuses it with `WALLET_OFF` while nixie has no wallet.
Two entries never share an `account`: the add draws a new short ID until the entry table holds none
like it.

## Groups

A deployment starts with one group, named by `default_group`. The server writes it as a
`vault.group_added` record and a `vault.group_default_set` record when it starts, once the
definitions snapshot exists, and only when no group row exists. A group name is 1 to 32 lowercase
letters, digits and hyphens, unique among live groups. Each group has a short ID from
`createShortID`, which `vault.groups.list` returns and a rule names.

- An entry added with no group lands in the default group.
- The default group cannot be removed: `GROUP_IS_DEFAULT`.
- A group that holds any entry cannot be removed, a forgotten entry included: `GROUP_NOT_EMPTY`.
- A group removed and added again under the same name gets a new short ID.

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
  entry is forgotten. The sign-in broker makes this call.
- A forget waits on the same lock before it removes the keys, so a removal lands before the secret
  is read or after it was handed off.

## Forgetting an entry

`vault.forget` runs through the erasure runner as the `vault_entry` kind. The start transaction
rechecks the caller's device and captures the label key and the password key, and the
`vault_entries` projection folds `erasure.started` of that kind: it marks the entry `forgotten`,
advances its removal counter and raises its version. A rebuild from the records therefore keeps the
entry forgotten. The runner then waits on the entry's lock, and waits again on every retry, before
it removes both keys. It registers the erasable whether or not the vault is on, so a start that
crashed finishes after a restart. The entry's row stays, with its origins and username, in the state
`forgotten`.

## Rules

A rule can hold `vaultGroups`, a list of group short IDs. A rule that names it matches only a call
whose `entryGroup` is one of them, and a call on no entry matches no such rule. Removing
`vaultGroups` from an allow widens it, so the widening check asks for it.

The model or the user names each group of a mandate by its name, through the model's
`rule.propose_mandate` tool or the `rules.proposeMandate` call. nixie looks up each name in
`vault_groups` in the proposal's transaction and stores the group's short ID in the rule, so the
model never passes a group's UUID. nixie refuses the whole mandate with the reason
`unknown_vault_group` when no group holds a name, and the API returns that refusal as `INVALID` with
the names in `unknownGroups`. With the vault off, every name is unknown. A group that is removed and
then added again under the same name gets a new short ID, so a rule that held the old group's short
ID matches nothing.

## Signing in

The vault adds 4 tools while the vault feature is on. The vault part builds them on the computer's
tools and on the browser guest's [fill ops](computer.md#filling-a-sign-in-form), so a `vault`
section needs a `computer` section.

| Tool                 | Effect           | Runs   | Does                                                                    |
| -------------------- | ---------------- | ------ | ----------------------------------------------------------------------- |
| `account.list`       | `note`           | direct | lists each live entry with its account, label, group, origins, username |
| `account.inspect`    | `read`           | direct | reports each field and frame the fill would look at, and fills nothing  |
| `account.sign_in`    | `sign_in`        | queued | fills the page's username and password fields, and presses `submit`     |
| `account.add_origin` | `account_origin` | queued | adds the origin of the tab to an entry                                  |

`account.sign_in` takes a `tab`, an `account` and a `submit` element of the tab's latest snapshot.
It returns the page after the submit and a `status`:

| `status`    | When                                                                          |
| ----------- | ----------------------------------------------------------------------------- |
| `signed_in` | the page navigated after the click, and the new page holds no password field  |
| `next_step` | the page navigated, and the new page holds a password field: a two-step login |
| `filled`    | the page stayed after the click                                               |

A `filled` result carries the fill report, and tells the assistant to reset the password through its
own mailbox for an entry it owns, or to ask the user for any other. A call whose page after the
submit failed to load refuses with `FAILED`.

### What runs before the decision

The `prepare` hook of `sign_in` and `add_origin` reads the tab's origin and URL from the guest, and
refuses at once, with no card, for `UNKNOWN_ACCOUNT`, `WRONG_KIND`, `ACCOUNT_FORGOTTEN`,
`ORIGIN_MISMATCH` (the tab's origin is none of the entry's), `ORIGIN_KNOWN` (for `add_origin`),
`TAB_GONE` and `QUEUED_ONLY`. No tool takes an origin. The hook puts the tab's origin, the tab's URL
and the entry's version inside the hashed call, and keeps them in memory for the attempt.

### What runs after the approval

The action queue runs the call, and the broker does these in order:

1. It reads the entry again and refuses with `ENTRY_CHANGED` when the entry is forgotten or its
   version differs from the one the card showed.
2. It reads the secret through `fill` and sends the guest a fill frame over the private channel. The
   secret lives inside that call, and nothing logs the frame's body. An update takes no lock, so
   `fill` reads the entry's version again after it reads the secret, and hands nothing off when the
   version moved: the attempt then refuses with `ENTRY_CHANGED`.
3. The guest checks the live origin and URL, then the submit element, then the form, and fills
   nothing when a check fails. A refusal is `ORIGIN_MISMATCH`, `PAGE_CHANGED`, `STALE_ELEMENT`,
   `NO_FIELD`, `CROSS_ORIGIN_SUBMIT`, `TAB_GONE` or `FAILED`, and carries the report where it helps.
4. The guest fills each role it finds, presses `submit` and reads the page after.

An attempt that ends in a refusal keeps the refusal's code, its sentence and the fill report in the
reason that the action records, so the assistant reads `CROSS_ORIGIN_SUBMIT` and why each field was
skipped. A call that finds the computer busy or moving asks the queue to retry, and keeps what it
expects of the page for the retry.

Policy runs again before each attempt, and a deny wins. The attempt's scan of the form's request
leaves the entry's own secret out when the request goes to one of the entry's origins, because the
generic secret scan refuses every request that holds `password=`. A request to any other host is
scanned whole.

### Policy and cards

- `sign_in` is an effect that a trusted place at `act` allows with no card. `account_origin` is in
  `alwaysAskEffects`, and no [trust level](../policy/places.md#the-directory) allows it, just as
  none allows `spend`. `add_origin` therefore always asks and offers no "always allow", as
  [the decision point](../policy/decision-point.md#the-stages) says. A wrong origin would hand the
  entry's password to another site.
- A rule's `vaultGroups` field matches a `sign_in` or `add_origin` only on an entry in one of its
  groups, by the entry's group short ID.
- The card shows the entry's account ID, label, group name, username and origin, and "forgotten"
  once the entry is. The `add_origin` card shows the entry's origins beside the new one.
  `rule.list`, a mandate card and a rule's sentence show each group by its name.
- "Always allow" on a `sign_in` pins the site place and the call's arguments, the account included.
- An answer to a card whose entry changed since the proposal fails as `CONFLICT`: the handler
  appends `:entry_changed` to the action hash it compares with the client's, or with the hash the
  proposal was made under when the route sends none, as the host's route does. An attempt that finds
  the change later refuses with `ENTRY_CHANGED`.

### Keeping the secret out of the model's reach

The guard that the vault binds reads each live entry's secret, and skips forgotten and locked
entries. It dots out a secret of any length, so a short password turns each of its occurrences into
dots.

- Before a result of an `account.*` or `computer.*` tool reaches the model, the guard replaces each
  secret in its text with dots. A page that `computer.browser_open` stores is dotted before it is
  stored, and a stored page read through `web.fetch` is dotted again.
- The checking proxy's URL scan refuses a URL that carries a secret, plain or encoded, to a host
  outside the entry's origins.
- Chromium's password manager and autofill are off, so the profile never saves a password.

An entry's `place_id` column holds the place that covers the first origin's site when the entry is
added, and stays empty for an origin that has no place or that a block covers.

## The vault screen

The web client's vault page lists the entries, adds one, changes an entry's group or password,
reveals a password after a fresh tap, forgets an entry after a confirm, and manages the groups. The
page keeps a revealed password in component state, never in the query cache, and drops it on Hide. A
form that takes a password reads its fields when it sends, so the mutation cache never holds one.
The nav entry shows only while the `vault` feature is on.
