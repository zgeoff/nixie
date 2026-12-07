# The vault

The vault holds the passwords of the accounts that the assistant signs in to, each sealed so that
only the server can open it. The server cannot open a [locked entry](#locked-entries) without a tap
from one of the user's passkeys. The user adds, changes, lists, reveals and forgets entries from the
web client, and sorts entries into groups that [rules](../policy/rules.md) can name. The assistant
signs in to an entry's site in its browser without seeing the password. The vault module owns the
entries, the groups, their API calls and the `account.*` tools. The credential store reads an
entry's secret through the vault's backend, and the erasure runner forgets an entry.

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

`pending_notice_after` is how long a pending entry waits for a sign-in before it raises a notice,
and `dumps_kept` is how many page dumps nixie keeps. See
[entries that wait](#entries-that-wait-for-a-sign-in) and [debugging a fill](#debugging-a-fill).

## What the vault stores

An entry is a password with a label, one or more exact origins, an optional username and a group.
The plain fields sit in two projections of the `vault.*` records, and a third table marks keys that
a write is about to remove:

| Table             | Holds                                                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `vault_groups`    | one row per live group: its random ID, its short ID, its name and a default flag                                           |
| `vault_entries`   | one row per entry: its IDs, kind, group, origins, username, version, state, removal counter, whether the assistant owns it |
| `vault_key_marks` | the key IDs that a write made or is about to remove                                                                        |

Two more projections hold [the lock key pair](#the-lock-key-pair).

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
Two entries never share an `account`: the add draws a new short ID until the entry table holds none
like it. An entry of the kind `card` holds a number, an expiry and a code in place of a password,
and no origin and no username, as [Card entries](#card-entries) says.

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

| Call                        | Does                                                           | Passkey check   |
| --------------------------- | -------------------------------------------------------------- | --------------- |
| `vault.add`                 | adds a password or card entry and returns its `account`        | `vault_write`   |
| `vault.update`              | changes an entry's group, its password or a card's budget      | `vault_write`   |
| `vault.forget`              | forgets an entry through the erasure runner                    | `vault_write`   |
| `vault.list`                | lists each entry with its label, group and state               | none            |
| `vault.reveal`              | returns a password or a card's secret, writes `vault.revealed` | `locked_answer` |
| `vault.lock`                | seals an entry to the lock public key                          | none            |
| `vault.unlock`              | takes the lock off an entry                                    | `locked_answer` |
| `vault.setUpPasskey`        | stores a passkey's copy of the lock private key                | `locked_answer` |
| `vault.replaceRecoveryCode` | replaces the recovery copy of the lock private key             | `locked_answer` |
| `vault.groups.list`         | lists the groups with their entry counts                       | none            |
| `vault.groups.add`          | adds a group                                                   | `vault_write`   |
| `vault.groups.remove`       | removes an empty group that is not the default                 | `vault_write`   |
| `vault.groups.setDefault`   | makes a group the default                                      | `vault_write`   |

A `vault.update` that sets a new password on a locked entry takes the `locked_answer` check with the
op `update` instead of `vault_write`, and a `vault.forget` of a locked entry takes it with the op
`forget`, as [the checks](#the-checks) say.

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

## Card entries

A card entry seals its number, its expiry and its code together, as one JSON secret under a key ID
of its own, as the vault seals a password. The label seals as for any entry. The entry's row and its
`vault.entry_added` record hold the card's other fields, which are not secret:

| Field           | Holds                                                                                   |
| --------------- | --------------------------------------------------------------------------------------- |
| `fingerprint`   | the HMAC of the number under the vault's binding key, the only form that a record holds |
| `frame_origins` | the payment frames that the card may fill, as origins                                   |
| `currency`      | the ISO code that the card bills in, or null                                            |
| `budget`        | `card-<account>`, the name of the card's own spend budget                               |

`vault.add` with the kind `card` takes `currency`, `secret`, `frameOrigins`, `group` and
`monthlyBudget`, and `vault.update` of a card takes `monthlyBudget`. Each writes a
`wallet.budget_set` record with the card's budget and its limit in USD micros, in the transaction
that writes the entry or changes it, so a card never exists without a budget. A card with no
`monthlyBudget` gets the wallet's default of 65 USD. A text that is no amount above 0 refuses with
`BAD_BUDGET`, and a password on a card or a budget on a password entry refuses with `WRONG_KIND`.
`vault.reveal` of a card returns `{ number, expiry, code }` after a fresh tap from a full session. A
locked card works as any locked entry, because the lock seals the same secret.

`wallet.pay` fills a card into a checkout through the same broker and the same credential store as a
sign-in, as [paying](wallet.md#paying) says. The scan of the fill's requests leaves the card's
number out when the request goes to the checkout's origin or to one of the card's payment frames,
and refuses a request that holds the number anywhere else.

The vault holds no card hooks until [the wallet](wallet.md) binds them with `bindCards`. While the
wallet is off, the vault keeps each card entry it holds, and `vault.list` still lists it by its kind
and label with no budget. Every other call on a card refuses while the wallet is off:

- `vault.add` of a card refuses with `WALLET_OFF`.
- `vault.update`, `vault.forget`, `vault.reveal`, `vault.lock` and `vault.unlock` of a card refuse
  with `FEATURE_OFF` for the feature `wallet`.

The guard dots out a card's number as it dots out a password, and the digest of a write replaces the
number, the expiry and the code with a keyed hash.

## Locked entries

The user can lock an entry, so that only a tap from one of the user's passkeys opens its secret,
whatever a rule says. A second seal holds the secret, encrypted under a random secret key that the
server cannot open. `vault.lock` seals that key to the vault's lock public key, as
[Sealed entries](#sealed-entries) says, so locking needs no tap and any passkey that holds a lock
copy opens the entry. The label, group, username and origins stay readable, so lists, `account.list`
and approval cards show a locked entry with no unlock.

An entry that was locked before the vault had a lock key pair holds its secret key in another form:
one wrapper for each of the entry's own passkeys, opened by that passkey's PRF output on the entry's
salt. No call makes such an entry any more. [Keys](#keys), [The checks](#the-checks) and
[The calls](#the-calls) describe it, and the first call that opens one moves it onto the lock key
pair, as [Moving an entry onto the lock key pair](#moving-an-entry-onto-the-lock-key-pair) says.

**Why:** a rule decides whether nixie may use an entry that the server can read. A wrong rule, a bug
in the decision point or a tricked assistant still reads nothing from a locked entry. Each use of
its secret costs the user a tap, so the user locks only the entries that need it.

The user can lock an entry with no tap once the vault has a lock key pair, which the first lock
makes with one tap, as [The vault screen](#the-vault-screen) says. With a fresh tap, the user can
unlock it, reveal it, update it, forget it, and approve an `account.sign_in`, an `account.rotate` or
a `wallet.pay` on it, as [Approving a call on a locked entry](#approving-a-call-on-a-locked-entry)
says. Whether the user's passkey returns a PRF output is an open question, which the
[locked vault entries issue](https://linear.app/zgeoff/issue/GEO-2814) tracks. A passkey with no PRF
output can hold no lock copy, so it makes no lock key pair and opens no locked entry, and every
other part of the vault works.

### Keys

An entry locked for its own passkeys holds these keys:

| Key               | Where it lives                                                    | Opens                           |
| ----------------- | ----------------------------------------------------------------- | ------------------------------- |
| label key         | the key store, as for any entry                                   | the label                       |
| sealed secret     | the key store, under the key ID that `secret_key_id` names        | nothing without the secret key  |
| secret key        | an AES-GCM key that only a wrapper holds                          | the sealed secret               |
| wrapper, per copy | the key store, under a random key ID that `locked_wrappers` names | the secret key, for one passkey |

The sealed secret is the secret encrypted under the secret key, and its key store row reads as
`locked_secret`, never as `secret`, so a read of an unlocked secret finds nothing. A wrapper is the
secret key encrypted under a key that HKDF-SHA256 derives from the passkey's PRF output, the entry's
salt and the entry's ID. Each ciphertext binds the entry, and a wrapper also binds its credential,
so a copy moved to another entry or passkey fails to open. Every wrapper of an entry holds the same
salt, which is also the PRF input that `passkeys.challenge` returns as `prfSalt` for a
`locked_answer` check on that entry. For an entry with no wrapper that is not sealed, the challenge
carries a salt that an HMAC under the vault's binding key makes from the entry's account.

### The checks

`locked_answer` takes the ops `unlock`, `reveal`, `update`, `forget`, `answer` and `resume`. The
challenge binds the op and the account, or for `answer` the proposal and its action hash, and for
`resume` the action, and never the PRF output, so the request that carries the assertion and its
output answers the challenge with no loop. An `update` check names its fields, and the server binds
the tap to the keyed digest of them, as a `vault_write` check does, so no new password sits in a
challenge or in the record of a used tap. The ops `set_up` and `recovery_code` name no entry, as
[the lock key pair](#the-lock-key-pair) says.

For an entry locked for its own passkeys, the web client asks for the PRF extension with the entry's
salt, and sends `prf: { credentialID, output }` from the same assertion beside the passkey. It drops
the output once the request returns. The server accepts a `prf` only when its credential is the
assertion's own, and refuses `PRF_MISMATCH` otherwise. A call with no key field refuses `NO_PRF`,
and so does a passkey that returned no output. The contract accepts only the 32 bytes of a PRF
output, as 43 base64url characters with or without padding, because a shorter output makes a
wrapping key with too few values. A sealed entry takes `entryKey` in place of `prf`, as
[Sealed entries](#sealed-entries) says.

### The calls

- `vault.lock` takes the entry's account and no passkey. It makes a new entry key, seals the secret
  under it, seals the entry key to the lock public key, and writes `vault.lock_changed`, which sets
  `is_locked`, names the sealed secret and the sealed entry key, and raises the version. It then
  removes the old secret key, in that order, so a key-store backup from before the lock cannot open
  the new sealed secret. It refuses `NO_LOCK_KEY` while the vault has no lock key pair or no live
  passkey holds a lock copy, and changes nothing when it refuses.
- `vault.unlock` makes a new secret key that the key store holds unwrapped again, as for any entry,
  and removes every wrapper, the sealed secret and their keys.
- `vault.reveal` takes a key field for a locked entry only. `vault.update` with a new password on a
  locked entry takes one and seals the new secret under the same secret key, so the wrappers or the
  sealed entry key stay. A group change alone needs no key field.
- `vault.forget` of a locked entry takes a tap on a challenge that binds the op `forget` and the
  entry's account, and no key field, because a forget opens nothing. No passkey window covers it,
  and it refuses `PASSKEY_REQUIRED` with no tap. The start transaction of the erasure reads the
  entry again and refuses when the entry is locked and the call brought no such tap. A forget that a
  window allowed while the entry was unlocked therefore erases nothing once a lock commits first.
- A call on an entry locked for its own passkeys refuses `NO_COPY` for a `prf` whose credential
  holds no wrapper for the entry.

**Why:** a lock asks for no tap because it only takes access away from the server, and the user can
undo it with a tap. Only the first lock in a vault asks for one, to make the lock key pair. A forget
of a locked entry asks for one because it cannot be undone, and an open passkey window must not be
enough to destroy a secret that the user chose to guard with a tap.

### Moving an entry onto the lock key pair

A `vault.reveal`, a `vault.update` with a new password, or an approval answer that opens an entry
locked for its own passkeys also moves the entry onto the lock key pair, when the vault has one and
the tapping passkey holds a lock copy. The server seals the entry's secret key, which the tap just
opened, to the lock public key, names it as the entry's sealed entry key, and removes every wrapper.
The entry keeps its secret key, its sealed secret and its version, so an approval card that hashed
the version still matches. Any passkey with a lock copy then opens the entry, including one that
held no wrapper.

The move runs inside the call, in a transaction of its own, once the call's own work has committed:
the secret is read, the new password is stored, or the approval answer is recorded. That transaction
names the sealed entry key and removes the wrappers together. It reads the entry, the lock key pair,
the lock copies and the wrappers first, and leaves the entry as it was when the vault has no lock
key pair, when the tapping passkey holds no lock copy or no wrapper, or when any of them changed
since the server sealed the key. A move that fails changes nothing: the call still succeeds, the
entry stays locked for its own passkeys, and the next call that opens it moves it. The server logs a
move that fails after an approval answer.

The tapping passkey opened the entry before the move and opens it afterwards, so a move never leaves
an entry that nothing opens. A `vault.unlock` moves nothing, because the entry stops being locked.
After the transaction, the server destroys the removed wrappers' keys, which end with a
`vault.keys_destroyed` record with the cause `copy_removed`.

The unwrapped secret key and the PRF output live in memory for the one call. The backend reads a
locked entry's secret only through a key that the running call holds open. A reveal holds the key
open inside its own call. An approved `account.sign_in`, `account.rotate` or `wallet.pay`, as
[approving a call on a locked entry](#approving-a-call-on-a-locked-entry) says, holds it for one
attempt of its queued action, so the fill in that attempt reads the secret. A reveal or a fill in
any other call holds no key and reads nothing. Nothing writes either to disk or to a log.

### Approving a call on a locked entry

An `account.sign_in`, an `account.rotate` or a [`wallet.pay`](wallet.md#paying) on a locked entry
writes a card that always asks: it offers no "always allow", and an allow decision still asks. The
vault adds its check to the list of fresh-tap checks that the proposals module keeps, so no core
module names the vault. For a row that the check matches:

- No passkey window covers the answer, so `approvals.answerProposal` takes a passkey every time.
- `approvals.answerProposals` refuses the row with `PASSKEY_REQUIRED`. An answer through a
  [host command](../deployment/host-commands.md) refuses it too, though a host command takes no
  passkey otherwise, because neither can carry a PRF output.
- The answer carries `prf` beside the passkey, or `entryKey` for a [sealed entry](#sealed-entries).
  The `locked_answer` check with the op `answer` binds the proposal and its action hash, so a tap
  for one proposal approves no other.
- The server unwraps the entry's secret key from `prf` only when all of these hold. It refuses with
  `NO_PRF`, `PRF_MISMATCH`, `NO_COPY` or `ENTRY_CHANGED` otherwise, and reads no secret.
  - The `prf` credential is the assertion's own credential.
  - That credential holds a wrapper for the entry.
  - The entry's version is the one that the card hashed.

The server keeps the unwrapped secret key in memory, by action, for one attempt of that action, and
never writes it or the PRF output to disk or to a log. The PRF output is gone once the key is
unwrapped. The server drops the key at the first of these:

- The attempt ends, by success, refusal, timeout, cancel or a throw.
- The action ends before its attempt, by a decline, a lapse, its deadline, a cancel or a forget.
- A pause or a close of the task bars the attempt. A barred key counts as none even after the task
  resumes, before the sweep drops it, so the attempt check and the attempt give the same answer.
- Two minutes pass while the key waits for its attempt. An attempt that has started keeps its key
  until it ends, however long it runs.

A retry, a restart and a task that paused before its attempt each find no key, so the action queue
holds the approved action in a [hold for a fresh tap](../core/actions.md#a-hold-for-a-fresh-tap).
`approvals.listItems` returns the held action in `lockedHolds`, and `approvals.answerLockedHold`
takes a passkey for the `resume` op with `prf`, and releases the action for its next attempt. The
approved proposal stays closed. A retry of an unknown outcome on such an action takes `prf` through
`approvals.answerUnknownOutcome`. An attempt that runs on a locked entry with no key refuses with
`TAP_REQUIRED` and fills nothing.

`account.rotate` on a locked entry seals the new password under the same secret key, so every
passkey's wrapper stays valid. A forget of the entry drops the keys that wait for an attempt, and
ends the access of each running attempt that holds one open, once its start commits. A forget that
refuses, such as one with no fresh tap, drops no key. The forget then waits only for a fill that
already runs.

`account.add_origin` and a group change on a locked entry read no secret, so the rules and the
passkey window cover them as on any entry. The guard dots out a locked secret, and the proxy's URL
scan refuses it, only while a running attempt holds its key open. Before the attempt opens the key
and after the key drops, nixie holds no copy of the secret to look for.

### Revoking a passkey

The vault fills the revoke guards that `modules/api` keeps. A revoke refuses `PASSKEY_NEEDED` while
the passkey holds the last copy of a locked entry that is not forgotten, from the client's
`passkeys.revoke` and from the server's command line alike. Unlock or forget that entry first. An
entry that is unlocked and locked again is sealed to the lock public key, so it stays locked through
the revoke once another passkey holds a lock copy. A revoke of a passkey that holds a copy that is
not the last removes its wrappers once the revoke commits. Only a live passkey counts as a copy.
While the vault is off, the locked entries stay on disk, so the server fills the guard with one that
refuses the revoke of a passkey that holds any copy of an entry that is not forgotten.

### Backups and the lock

A lock, an unlock, a move onto the lock key pair and each removed wrapper end with a
`vault.keys_destroyed` record, which the server's backup job counts as a forget end, so each makes a
backup due. The record follows the removal of the keys, because a set that started in between would
hold them. The record clears the marks of the removed keys in its own transaction, so a stop after
the last key is gone leaves a mark, and the next start removes the keys and writes the record.
`vault.lock` and `vault.unlock` return the backup state read at that record. `vault.list` returns
the state at the newest such record, or `null` while no key was destroyed, and the vault screen
shows it as it shows [a forget's backup state](../deployment/backups.md#a-forgets-backup-state), and
reads the list again while it is pending. The lock is whole once that state is complete.

### Forgetting a locked entry

A forget of a locked entry needs a fresh tap bound to that entry, as [The calls](#the-calls) says.
The start of the forget captures each wrapper's key ID with the label and the sealed secret, and
removes the wrapper rows, so the forget destroys every copy of the secret key. A forgotten entry is
no longer locked, so a reveal of it returns `[secret removed]`. A [sealed entry](#sealed-entries)
has no wrapper, and its forget destroys the sealed entry key.

### The vault screen

Each unlocked entry has a Lock button, and each locked entry has a Locked mark and an Unlock button.
The Lock button calls `vault.lock` and asks for no passkey. Reveal, Unlock, a new password and
Forget on a locked entry each ask for a tap. For a [sealed entry](#sealed-entries), a tap from a
passkey that cannot open it shows which passkeys can, and the setup of the tapped one.

The vault has no lock key pair at the first lock, so `vault.lock` refuses `NO_LOCK_KEY`. The web
client then reads a `set_up` challenge. When that challenge names a public key, another page made
the key pair in the meantime, so the web client asks for no tap and calls `vault.lock` again.
Otherwise it asks for one tap on that same challenge, makes the key pair and a recovery code, sends
`vault.setUpPasskey` with the tapped passkey's copy, the public key and the recovery copy, and calls
`vault.lock` again. The recovery code is 32 random bytes, shown once as base32 in groups of 4, with
a line that says to keep it outside the passkey manager. The web client keeps it in the page's
memory only until the user says it is saved, and it reaches no server call, log or store.

The web client shows a recovery code only after the vault answered that it stored the setup, and a
new `set_up` challenge then returned the `lock.recoveryCopy` that the web client sent. When the
reply is lost, or the read fails or returns another copy, the web client shows no code and says to
make a new one, because a shown code that opens nothing would fail the user at the moment they need
it. After a lost reply the entry stays unlocked, and the next click on Lock locks it with no tap
when the vault did store the setup. A refused setup stored nothing, so the entry stays unlocked and
readable.

The passkeys page has a "New recovery code" action while a listed passkey holds a lock copy. It
takes one tap from such a passkey, wraps the private key under a new code, sends
`vault.replaceRecoveryCode`, and shows the new code after the same answer and the same read. When
the server refuses `LOCK_KEY_EXISTS`, another replacement landed first, and the web client says that
a newer code exists and shows none.

## The lock key pair

The vault holds one RSA-OAEP key pair of 3072 bits, which the web client makes. The server stores
the public key and never sees the private key. It stores the private key only as the web client
wrapped it: one copy for each passkey that was set up, which only that passkey's PRF output opens,
and one recovery copy, which only the recovery code opens. An entry whose key is sealed to the
public key opens with any passkey that holds a copy, as [Sealed entries](#sealed-entries) says. The
web client makes the key pair at the first lock in a vault, as [The vault screen](#the-vault-screen)
says.

| Table               | Holds                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------- |
| `vault_lock`        | one row: the vault salt, the public key and the key store ID of the recovery copy         |
| `vault_lock_copies` | one row per passkey that holds a copy: its credential ID and the key store ID of its copy |
| `vault_entries`     | `entry_key_id`, the key store ID of an entry key sealed to the public key, or null        |

**Why:** the server reads an unlocked entry's secret already, so a lock that the server seals shows
it nothing new. Only the web client opens the private key, because a server that saw it during one
tap could read every locked entry. Each entry keeps its own key, so a tap gives the server the key
of one entry, and an unlock touches no other entry.

Both tables are projections of `vault.*` records, and a record names only key store IDs. Each
wrapped value is a key store row, wrapped again under the deployment key, so no record, projection
row or log line holds one. The server checks only a wrapped value's size and alphabet, and that the
public key imports as an RSA-OAEP key of 3072 bits.

### The challenge

`passkeys.challenge` takes `{ kind: 'locked_answer', op: 'set_up' }` and the same with
`op: 'recovery_code'`. It refuses `NO_PASSKEY` while no passkey is live, and `FEATURE_OFF` while the
vault is off. Its reply carries:

- `prfSalt`, the vault salt. The first such challenge makes the salt, 32 random bytes, and nothing
  changes it afterwards.
- `lock.publicKey`, or null while the vault has no key pair.
- `lock.copies`, the wrapped copy of each live passkey that holds one, with its credential ID.
- `lock.recoveryCopy`, only for `set_up`. The web client needs it to check a typed recovery code,
  and a new recovery code needs only a passkey's copy.

Each value is ciphertext or a public key, so it travels before the tap. The server reads all of them
while it holds one write transaction, the wrapped values in the key store included, so a reply never
pairs a public key with a copy that a later change has destroyed. It binds the challenge to that
state: to a digest of the public key, and for `recovery_code` to the key store ID of the recovery
copy as well. A client never supplies either bound value. The call that answers the challenge reads
them from the pending challenge, and builds the kind and the op of the binding it checks itself, so
a tap on any other challenge fails the check with the reason `binding`.

A challenge for a call that opens a sealed entry carries the same `prfSalt`, `lock.publicKey` and
`lock.copies`, with `lock.entryKey`, the entry key as the server sealed it to the public key. The
ops are `reveal`, `unlock` and `update` with the entry's account, `answer` for an approval that
opens the entry, and `resume` for a held action that does. The server reads these values in one
write transaction too. The challenge binds what it binds for any locked entry, as
[The checks](#the-checks) says. A challenge for one of those ops on an entry that is not sealed
carries the entry's own salt and no `lock`.

While the vault has a key pair, a `register` challenge carries `prfSalt`, `lock.publicKey` and
`lock.copies` too, and binds the digest of the public key, so the tap that allows a new passkey also
opens the private key in the web client. While the vault has no key pair or is off, a `register`
challenge carries none of them, and makes no salt.

### The calls

`vault.setUpPasskey` takes a tap on a `set_up` challenge and that passkey's `copy`. The copy is
stored for the credential that answered, whatever the client says.

- The first setup also carries `publicKey` and `recoveryCopy`. The contract refuses one without the
  other.
- It refuses `LOCK_KEY_EXISTS` when the vault's public key is not the one its challenge returned.
  That covers a second first setup, 2 first setups that race, and a copy made for a key pair that a
  revoke has since removed or a new setup has replaced.
- It refuses `NO_LOCK_KEY` for a copy with no public key while the vault has no key pair.
- It refuses `LAST_COPY` when the passkey holds the only live copy, because nothing could repair a
  replacement that fails to open. A passkey that holds one of several copies replaces its own, and
  the old copy's key is destroyed.

`vault.replaceRecoveryCode` takes a tap on a `recovery_code` challenge and the new `recoveryCopy`.
It refuses `NO_LOCK_KEY` while the vault has no key pair, and `NO_COPY` for a passkey that holds no
copy, because only a passkey that opens the private key can wrap it again. It refuses
`LOCK_KEY_EXISTS` when the public key or the recovery copy changed since its challenge, so of 2
replacements from the same state only the first lands. The old recovery copy's key is destroyed.

Both calls store the wrapped values in the key store first, each under a mark. One transaction then
checks the passkey check's guard, that the answering passkey is still live, and the vault's state
again, and only then writes the records and clears the marks. A refusal removes the keys it stored,
and a stop in the middle leaves marks that the next start removes.

### A new passkey's copy

[`passkeys.register`](../policy/passkeys.md#registering) takes an optional `copy`, the private key
as the web client wrapped it for the passkey it adds. The API stores the copy through the vault, in
the same order as the calls above: the wrapped value goes to the key store first, under a mark, and
the registration's own transaction names it for the new passkey. Before that first write, the API
runs every check that the transaction runs, and checks the conditions below. A registration that the
API refuses, or that an earlier call with the same action ID answered, writes nothing to the key
store. The transaction names the copy only when all of these hold:

- A passkey's tap on a `register` challenge allowed the registration, and that challenge returned a
  key pair. A registration that a host code allowed stores no copy.
- When `passkeys.registrationOptions` checked that tap, the passkey that tapped held a copy whose
  wrapped value the key store held. A passkey that gets its copy after its tap allows none.
- The vault's public key is still the one that challenge returned.
- The passkey that allowed the registration is still live, and the key store still holds the wrapped
  value of its copy.

The copy is stored for the credential that the registration verified, whatever the client says. In
every other case the passkey is added without a copy and the saved value is removed. A registration
whose transaction fails adds no passkey, and the API removes its saved value too.

A second send of a registration that succeeded stores nothing. `passkeys.register` answers a
registration the same with or without a stored copy, and `passkeys.list` returns whether the passkey
holds one.

The web client gives a new passkey its copy while it adds the passkey from the Passkeys page:

1. The tap that allows the new passkey returns the tapping passkey's PRF output on the vault salt,
   and the web client opens the private key with that passkey's copy.
2. `passkeys.registrationOptions` returns `prfSalt` while the vault has a key pair, and the prompt
   that makes the new passkey asks for PRF output on it, whether or not the first tap opened the
   private key.
3. When the new passkey returns PRF output, the web client wraps the private key for it, checks the
   wrap, and sends it as `copy`.
4. When the new passkey returns none, the web client registers it without a copy and asks it for one
   more tap, on a `set_up` challenge, and `vault.setUpPasskey` carries the copy.

The web client holds the private key from the first tap until the add ends, and overwrites it then,
whether the add succeeded, failed or was cancelled. A new passkey ends up without a copy when the
passkey that allowed it cannot open the private key, when the extra tap is cancelled or refused,
when a host code allowed it, when the copy cannot be wrapped, or when the key pair changed during
the add. The page then says that the new passkey cannot open a locked entry yet, and offers the
setup that [Sealed entries](#sealed-entries) describes for it. The page makes no such offer for a
new passkey that returns no PRF output at the extra tap.

### Sealed entries

A sealed entry is a locked entry whose secret key, the entry key, is sealed to the lock public key
under RSA-OAEP with SHA-256. `vault_entries.entry_key_id` names the key store row that holds the
sealed entry key, and the row reads as `entry_key`. The entry has no wrapper. `vault.lock` seals an
entry with no passkey, so its write transaction checks what a tap would have checked. It commits
only while a live passkey holds a lock copy and the public key is the one the entry key was sealed
to. A lock prepared for a key pair that a revoke and a new setup replaced refuses, and the entry
stays unlocked and readable. A lock, and a [move](#moving-an-entry-onto-the-lock-key-pair), count a
lock copy only while the key store holds its wrapped value. After a restore of older data beside a
newer key store, a copy's row can name a value that is gone, and no passkey could open an entry
sealed while that copy alone counted.

Only the web client opens a sealed entry:

1. The web client asks for a challenge, and for the passkey's PRF output on the vault salt in the
   tap.
2. It derives a key with HKDF-SHA256 from the PRF output and the vault salt, and opens the tapped
   passkey's own copy from `lock.copies`. The copy holds the lock private key.
3. It opens `lock.entryKey` with the private key, and sends the entry key's 32 bytes as `entryKey`
   beside the passkey.

The private key, the PRF output and the entry key live in that one call in the web client, and the
web client overwrites the private key when the call returns. The PRF output on the vault salt goes
to no server call. The web client counts a PRF result that is not 32 bytes as none, at a tap and
when a passkey is made, because a key derived from a shorter result could be guessed.

`vault.reveal`, `vault.unlock`, `vault.update` with a new password, `approvals.answerProposal`,
`approvals.answerLockedHold` and `approvals.answerUnknownOutcome` take `entryKey` for a sealed
entry, and `prf` for an entry locked for its own passkeys. Of the challenges that name an entry,
only the challenge of one of those calls carries `lock`. The challenge of a `vault.forget` carries
no salt and no `lock`, and the web client opens no key for it and sends none.

The server checks in this order, and changes nothing when it refuses:

1. The passkey assertion and its binding, as for any `locked_answer` check.
2. That the entry is in a state the call takes. On an approval answer, the entry's version is the
   one the card hashed, and the server refuses `ENTRY_CHANGED` otherwise. `vault.unlock` refuses
   `ACCOUNT_NOT_FOUND`, `ACCOUNT_FORGOTTEN` or `NOT_LOCKED`. `vault.reveal` refuses
   `ACCOUNT_NOT_FOUND`, and `vault.update` with a new password refuses `ACCOUNT_NOT_FOUND` or
   `ACCOUNT_FORGOTTEN`.
3. That the call's key field fits the entry. A sealed entry refuses `KEY_MISMATCH` for a `prf`, for
   both fields and for neither. An entry locked for its own passkeys refuses `KEY_MISMATCH` for an
   `entryKey`, with or without a `prf`, and keeps `NO_PRF` for neither field.
4. That the entry key opens the sealed secret. It refuses `KEY_MISMATCH` otherwise, and for an
   `entryKey` that is not exactly the 43 characters that 32 bytes make as base64url with no padding.
   Padding, white space or spare bits in the last character make the text another text, and the
   server refuses it. The contract takes any text as an `entryKey`, so the form of the key is never
   checked before the assertion.

Steps 2 to 4 run in the transaction of step 1, before the server records the assertion. A call that
one of them refuses writes no `passkey.used` record, leaves the passkey's counter and last use as
they were, and opens no passkey window.

The server uses an entry key only after it has opened the sealed secret, so it never seals a new
password or holds a key for an approved action under a key that is not the entry's. An approved
action holds the entry key in memory for one attempt, and drops it as
[Approving a call on a locked entry](#approving-a-call-on-a-locked-entry) says for a secret key. No
record, table row or log line holds an entry key.

`vault.unlock` on a sealed entry makes a new secret key that the key store holds unwrapped, and the
entry stops naming its sealed entry key. `vault.update` seals the new password under the same entry
key, so the sealed entry key stays. A forget captures the sealed entry key with the entry's other
keys, and the entry stops naming it at the forget's start. An unlock and a forget both destroy the
sealed entry key's row, and each ends with a record that makes a backup due. An unlock writes
`vault.keys_destroyed` with the cause `unlock`, as [Backups and the lock](#backups-and-the-lock)
says, and a forget writes the `erasure.finished` record of its erasure. Once no entry names an entry
key, a revoke of the passkey with the last lock copy goes ahead.

When the tapped passkey cannot open the entry, the web client says so and makes no call that opens
the entry. That covers a passkey with no copy in the challenge, a passkey that returned no PRF
output, and a copy that fails to open. The message names the live passkeys with `hasLockCopy` once
`passkeys.list` has answered. While the list loads, it says that it is checking. When the read fails
or waits for a connection, it says that the list did not load. For the first and the last case it
offers to set the tapped passkey up, in 2 ways:

- A tap from a passkey that holds a copy answers a `set_up` challenge of its own. The web client
  uses that tap only to open the private key, and sends its assertion to no call. The tap from the
  passkey to set up answers a second `set_up` challenge, and `vault.setUpPasskey` carries it.
- The recovery code takes the place of the first tap. The web client reads the code as base32 with
  or without spaces, in either case, and refuses text that is not 32 bytes. It opens
  `lock.recoveryCopy` with a key that HKDF-SHA256 derives from the code and the vault salt. The web
  client empties the field as the form is submitted, and runs the setup at once whether or not the
  browser is online.

The setup gives a copy only to the passkey whose tap could not open the entry. The web client asks
the browser for that credential alone on the last tap, and sends nothing when the first tap came
from that passkey or the last tap came from another one, so it never replaces another passkey's
copy.

Before it sends a copy or a recovery copy, the web client opens it again and checks that the private
key opens a value sealed to the lock public key. A passkey that returns no PRF output never opens a
locked entry, so the web client offers no setup for it.

### Revoking a passkey that holds a lock copy

A revoke removes the passkey's lock copy in its own transaction and destroys the copy's key once it
commits. A revoke of the passkey with the last live copy:

- refuses `PASSKEY_NEEDED` while an entry that is not forgotten names an entry key, because nothing
  else could open that entry;
- otherwise removes the public key and the recovery copy too, so the next setup makes a new key pair
  and a new recovery code. The vault salt stays.

While the vault is off, the guard refuses the revoke of any passkey that holds a lock copy, whatever
the entries hold, as well as the revoke that [Revoking a passkey](#revoking-a-passkey) describes.

`passkeys.list` returns `hasLockCopy` for each passkey. The API takes the flag from a reader of
`vault_lock_copies` that the vault module gives the server whether the vault is on or off, so the
flag is true to the stored copies while the vault is off. The passkeys page shows the flag for each
live passkey while at least one listed passkey holds a copy, and says nothing about the lock key
otherwise.

Each destroyed key ends with a `vault.keys_destroyed` record, as
[Backups and the lock](#backups-and-the-lock) says, with the cause `copy_replaced`,
`recovery_replaced`, `copy_removed` or `lock_key_removed`.

**Why:** a revoke keeps the key pair while another passkey holds a copy, because a new key pair on
each revoke would leave every other passkey without a copy. The revoke of the last copy refuses
while an entry is sealed, because the recovery code would then be the only way to open that entry,
and the user may have lost the code.

### The recovery code

The recovery code only sets a passkey up, as [Sealed entries](#sealed-entries) describes, and no
call takes it. A user who lost every passkey adds one with a
[host code](../policy/passkeys.md#registering), then gives it a copy with the recovery code. nixie's
calls return the recovery copy only to a signed-in session and read a secret only after a passkey
tap, so the code alone reads nothing through nixie. Nobody can guess 32 random bytes, so HKDF
derives the code's wrapping key and nothing stretches it.

### What the lock leaves open

- A signed-in session locks an entry with no tap, so a stolen session can lock entries. Each one
  asks the user for a tap at its next use, and an Unlock with a tap removes the lock.
- A key store backup from before a revoke, or from before a new recovery code, still holds the old
  copy. Someone with that backup, its recovery key, and the revoked passkey or the old code can open
  the private key, and with it each sealed entry key they also hold. Only a new password at each
  locked entry's site ends that.
- A recovery copy that someone kept from before a new recovery code still opens with the old code.
- A user who loses the recovery code and every passkey with a copy can open no sealed entry, and
  gets a secret back only where its site lets the user reset it.
- A passkey whose PRF output differs between its creation and a later tap gets a copy that fails to
  open. `hasLockCopy` says only that a copy is stored, so it stays true for that passkey.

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
`forgotten`. Once the entry is forgotten, nixie also clears the cookies and storage of each of its
origins in the browser profile, so the assistant is signed out of the site. The clear reaches the
cookies of a parent domain that the browser sends to the origin.

While the vault is off, `vault.forget` answers `FEATURE_OFF`, so no forget starts. A forget that
started before the vault was turned off stays unfinished until the vault is on again, because only
the vault clears the browser's cookies and storage for the entry's origins.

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

The vault adds 6 tools while the vault feature is on. The vault part builds them on the computer's
tools and on the browser guest's [fill ops](computer.md#filling-a-sign-in-form), so a `vault`
section needs a `computer` section.

| Tool                 | Effect           | Runs   | Does                                                                    |
| -------------------- | ---------------- | ------ | ----------------------------------------------------------------------- |
| `account.list`       | `note`           | direct | lists each live entry with its account, label, group, origins, username |
| `account.inspect`    | `read`           | direct | reports each field and frame the fill would look at, and fills nothing  |
| `account.sign_in`    | `sign_in`        | queued | fills the page's username and password fields, and presses `submit`     |
| `account.add_origin` | `account_origin` | queued | adds the origin of the tab to an entry                                  |
| `account.sign_up`    | `account_create` | queued | makes a password and a new entry, and fills the page's sign-up form     |
| `account.rotate`     | `sign_in`        | queued | fills a change-password or reset page with a new password               |

`account.inspect` takes a `tab`, and `kind` set to `password`, the default, or `card`. A card look
reports the card fields that [`wallet.pay`](wallet.md#paying) would fill on a checkout, and takes
the `card` it names to count that card's payment frames as allowed.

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

### Signing up

`account.sign_up` takes a `tab`, a `label`, a `username`, a `submit` element and optionally a
`group` and `passwordRules`. The rules hold a `maxLength` from 8 to 64 and a `symbols` flag. With no
rules the password has 24 characters with symbols. The assistant fills any other field, such as a
name, with `computer.browser_fill` before it calls the tool.

The `prepare` hook resolves the group, which is the default group when the call names none, and
refuses with `BAD_RULES` for a `maxLength` outside 8 to 64, `UNKNOWN_GROUP` for a group no one named
and the refusals of a sign-in that fit. The hook puts the tab's origin and the group in the hashed
call. The entry's one origin is the tab's origin, and the entry is owned by the assistant.

After the approval, the broker makes the password and writes the entry as `pending` before it sends
the guest a fill frame, in the same transaction that checks the group is still the one the call was
approved for. A group that changed since the approval refuses with `UNKNOWN_GROUP` and makes no
entry. The frame fills the `username` role and every `new_password` field with the one password.
When the computer never started the call, or the guest refused and says it filled no field, the page
never saw the password, so the broker removes the entry and keeps the site's cookies. The broker
keeps an entry that the user locked in the meantime, because only a tap forgets a locked entry. Any
other outcome keeps the entry, because the page may hold the password and the site may have taken
it: a refusal after the guest filled a field, a reply that never came, or a browser that threw. The
result then names the entry, and the entry stays `pending`. The result of a fill that ran is the
sign-in's, with the entry's `account` and its `state`. The state is `ready` for `signed_in` and
`next_step`, and `pending` for `filled`, when the page stayed.

### Rotating a password

`account.rotate` runs on a change-password page or a reset page. It takes a `tab`, an `account`, a
`submit` element and optionally `passwordRules`. It refuses with `NOT_OWN_ACCOUNT` on an entry that
the assistant did not make, because a login name alone does not show where the site sends its reset
mail. A page with a current-password field gets the entry's password in it, and every new-password
field gets one new password. A reset page with no current-password field gets the new fields alone.

When the page navigated, the result is `changed` and the new password replaces the entry's secret.
When the page stayed, the result is `filled`, the entry keeps its old password, and the new one
exists nowhere. The guard, the failure record and the page dump all dot out that discarded password.
The result of `changed` and of `filled` names the `account`. The entry's new secret is written only
while the entry is still at the version that the approval named, so an edit that the user made while
the browser worked is never overwritten. `rotate` refuses `BAD_RULES` before any card, as `sign_up`
does. A page can fake `changed` by navigating away from a refused password. The next sign-in then
fails, and a reset through the assistant's mailbox puts the account right, so an entry holds one
password.

### Entries that wait for a sign-in

An entry is `pending` between a sign-up that has not been seen to work and its first sign-in. A
pending entry signs in like a ready one, and the first `account.sign_in` that reaches `signed_in` or
`next_step` writes `vault.entry_ready` and makes it ready. The guard also dots out a pending entry's
secret.

A sweep runs every hour. It writes one `vault.entry_unsettled` record for each pending entry that
waited longer than `pending_notice_after` with no sign-in, and never a second for one entry. That
record raises a quiet [notice](../channels/notices.md), and the entry counts with the other items
that wait. The notice's link opens the proposals page, and the user keeps or forgets the entry on
the vault screen. nixie never forgets a filled entry on its own.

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

See [the computer's fill op](computer.md#filling-a-sign-in-form) for the roles that each tool fills.

An attempt that ends in a refusal keeps the refusal's code, its sentence and the fill report in the
reason that the action records, so the assistant reads `CROSS_ORIGIN_SUBMIT` and why each field was
skipped. A call that finds the computer busy or moving asks the queue to retry, and keeps what it
expects of the page for the retry.

Policy runs again before each attempt, and a deny wins. The attempt's scan of the form's request
leaves the secrets of the fill out when the request goes to one of the entry's origins, scheme and
port included, because the generic secret scan refuses every request that holds `password=`. A
request to any other origin is scanned whole, and refused when it holds a secret of the fill, the
new password of a rotate included, or any other secret of the vault, in the clear or as a form or a
URL encodes it, with the hex digits of each escape in either case. The scan reads a form body one
field per line once it has left the secret out, so an emptied password field does not run into the
next field and read as a value.

### Debugging a fill

A fill that the guest refuses with a report, or that returns `filled`, writes an
`account.fill_failed` record with the tool, the account, the origin, the outcome, the report and
whether it holds a page dump. The report's URL and the field labels are erasable fields of the
record. A page can echo a password into the report's URL, field names, IDs or labels, so the server
runs the redaction pass over the whole record before it writes it.

The broker asks the guest to `inspect` with `isDump` set, and writes the dump to
`debug/fill/<sequence>.tar.zst` in the data folder, named by the sequence of the record, for a
developer on the server to unpack. The dump holds the tab's MHTML snapshot with every frame, each
frame's DOM, the accessibility tree, the URLs the page requested, the console log, the report and a
screenshot, as [the page dump](computer.md#the-page-dump) says.

The server runs the redaction pass over every text file before it writes the archive. Each vault
secret it can read, and each password the fill held when it began, shows as dots, in the clear,
percent-encoded with hex digits in either case, as a form encodes it, and escaped for JSON or HTML.
The passwords the fill held cover a password a rotate discarded, and an old password that an edit
replaced in the vault while the browser worked. The result of the call leaves out the same
passwords. nixie keeps the newest `dumps_kept` dumps. Forgetting the `account.fill_failed` record
deletes its dump, whether or not the vault is on, as [erasable fields](../core/erasable-fields.md)
says, and the model never reads one.

### Policy and cards

- `sign_in` is an effect that a trusted place at `act` allows with no card. `account_origin` is in
  `alwaysAskEffects`, and no [trust level](../policy/places.md#the-directory) allows it, just as
  none allows `spend`. `add_origin` therefore always asks and offers no "always allow", as
  [the decision point](../policy/decision-point.md#the-stages) says. A wrong origin would hand the
  entry's password to another site. No trust level allows `account_create` either, so a `sign_up`
  asks unless a rule allows it.
- A rule's `vaultGroups` field matches a `sign_in`, `rotate` or `add_origin` only on an entry in one
  of its groups, by the entry's group short ID. It matches a `sign_up` on the group the call names,
  or the default group.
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
entries. A locked secret that a running attempt holds open is dotted as
[Approving a call on a locked entry](#approving-a-call-on-a-locked-entry) says. The guard dots out a
secret of any length, so a short password turns each of its occurrences into dots. It matches a
secret in the clear, percent-encoded with hex digits in either case or a plus for a space, and
escaped for JSON or HTML. An echo in any other form, such as base64, stays as the page wrote it. A
secret of 3 or 4 digits alone, such as a card's code or a password of that form, matches only where
no digit, plain or encoded, sits beside it.

A card's code is the one secret that the URL scan skips, and that the scan of a fill's request looks
for only in the URL's query and the body. A path or a header, such as an asset's name or
`Content-Length`, can hold the same few digits by chance. A password of 3 or 4 digits gets no such
exemption.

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
reveals a password after a fresh tap, forgets an entry after a confirm, and manages the groups. It
also adds a card, lists each card with its currency and monthly budget and never its number, changes
a card's monthly budget, and reveals a card after a fresh tap. The page keeps a revealed password or
card in component state, never in the query cache, and drops it on Hide. A form that takes a secret
reads its fields when it sends, so the mutation cache never holds one. The nav entry shows only
while the `vault` feature is on.
