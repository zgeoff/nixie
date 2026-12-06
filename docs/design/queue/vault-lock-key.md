# One lock key for the vault

- **Status:** draft

Each locked entry belongs to the passkeys that hold a copy of its own key, so you pick a passkey for
each entry, and nixie never says which passkeys can open it. This design gives the vault one lock
key, and gives each of your passkeys one copy of it. After a one-time setup of each passkey, a tap
from any of them locks, opens or unlocks any locked entry. Your browser unwraps the lock key, so the
server still sees only the key of the one entry a tap opens.

The owner reads this design to sign it off, and a builder reads it to build
[GEO-2959](https://linear.app/zgeoff/issue/GEO-2959).
[Locked entries](../../architecture/connectors/vault.md#locked-entries) describes what is built, and
this design changes only what it names.

## Shape

```mermaid
flowchart LR
  challenge["passkeys.challenge"] -->|"vault salt, wrapped copies, wrapped entry key"| browser
  tap["passkey tap, PRF on the vault salt"] --> browser["web client"]
  browser -->|"unwraps its copy, then the entry key"| entryKey["entry key"]
  entryKey -->|"sent with the tap"| server["vault call"]
  server --> secret["sealed secret"]
```

## Terms

- The **vault lock key** is one AES-256-GCM key for the whole vault. Only the web client holds it
  unwrapped, within one call.
- A **lock copy** is the vault lock key wrapped for one passkey, under a key derived from that
  passkey's PRF output.
- The **vault salt** is one random 32-byte value per vault, the PRF input for every lock copy.
- An **entry key** is the AES-256-GCM key that seals one locked entry's secret, as today's secret
  key does.
- A **legacy wrapper** is an entry key wrapped for one passkey under the entry's own salt, as built
  before this design.
- The **approving credential** is the passkey whose tap approved a queued `account.sign_in`,
  `account.rotate` or `wallet.pay`.

## Contracts

The challenge for a locked op carries what the web client needs to unwrap the entry key. Every field
in it is ciphertext or a salt, so the server sends it before the tap:

```ts
const challenge = await client.passkeys.challenge({
  for: { kind: 'locked_answer', op: 'reveal', account },
});
// → {
//     options,
//     prfSalt: 'q1Vf…', // …existing field: now the vault salt
//     lock: {
//       copies: [{ credentialID: 'cr_9a', wrapped: 'Zk3…' }], // every live passkey's lock copy
//       entryKey: 'Hd8…', // the entry key wrapped under the vault lock key; null for a lock op
//       legacy: { salt: '7Qx…', wrappers: [{ credentialID: 'cr_4d', wrapped: 'p0L…' }] }, // or null
//     },
//   }
```

Each locked call sends the entry key in place of the PRF output:

```ts
await client.vault.reveal({ account, passkey, entryKey: 'kR2…' });
await client.vault.unlock({ account, passkey, entryKey: 'kR2…' });
// …the same for vault.update, approvals.answerProposal, approvals.answerLockedHold and
//   approvals.answerUnknownOutcome: `entryKey` replaces `prf`
await client.vault.lock({ account, passkey, entryKey: 'nE7…', wrappedEntryKey: 'Wq1…' });
// lock: the web client makes a new entry key and wraps it under the vault lock key
```

```ts
// vault module
interface LockedCall {
  // …existing account and passkey; `prf` goes
  entryKey: string; // the entry key's 32 raw bytes, base64url
  // the entry key wrapped under the vault lock key: always on vault.lock, and on any other
  // locked call that moves a legacy entry
  wrappedEntryKey?: string;
  // the tapping passkey's lock copy, only on a call that makes the vault lock key
  copy?: string;
}

const lockedErrors = {
  // …existing NO_PRF, kept for the web client's message; PRF_MISMATCH goes
  // …existing NO_COPY, kept for a legacy entry whose tapping passkey holds no legacy wrapper
  KEY_MISMATCH: { message: 'This key does not open the entry', status: 403 },
  LOCK_KEY_EXISTS: { message: 'The vault has a lock key already', status: 409 },
  NOT_SET_UP: { message: 'This passkey is not set up for locked entries', status: 403 },
};
```

Setting up a passkey takes 2 taps once. Both challenges are
`{ kind: 'locked_answer', op: 'set_up', credentialID }`, and the second one lists only that
credential in `allowCredentials`:

```ts
await client.vault.setUpPasskey({
  credentialID: 'cr_7e', // the passkey to set up
  passkey, // tap from a passkey with a copy
  newPasskey, // tap from cr_7e
  copy: 'Vx0…', // the vault lock key wrapped for cr_7e by the web client
});
// → {} or { error: 'ALREADY_SET_UP' } when cr_7e holds a copy
```

Each listed passkey says whether it holds a copy, and the passkeys page shows it:

```ts
// passkeys module. …existing fields of the listed passkey
interface ListedPasskey {
  hasLockCopy: boolean;
}
```

`vault.addLockPasskey`, its `add_passkey` op and `ALREADY_COPY` go. Events record the vault salt and
each lock copy, and the projections hold them in these tables. The key store holds the wrapped bytes
under each `key_id`:

```text
vault_lock          one row per vault, from the event that makes the salt
  salt              blob     the vault salt, 32 random bytes
vault_lock_copies   one row per passkey with a copy, from the copy's added and removed events
  credential_id     text     the passkey's credential, unique
  key_id            text     random key store ID of the wrapped vault lock key
vault entry         …existing fields
  entry_key_id      text     random key store ID of the entry key wrapped under the vault lock key;
                             null for an unlocked entry or one with legacy wrappers only
```

## Constraints

The server:

- Makes the vault salt in a write transaction at the first challenge for a locked op, before it
  returns the salt, and never changes it.
- Checks the passkey assertion and its binding as it does today. On an approval answer it then
  checks `ENTRY_CHANGED` as today, and then refuses `KEY_MISMATCH` when the entry key fails to open
  the sealed secret. It changes nothing on any refusal.
- Holds an approved action's entry key in memory only, for one attempt and at most 2 minutes, as
  today. It records the approving credential beside the key.
- Stores a `copy` only when the vault has no lock copy, in the call's own transaction. It refuses
  `LOCK_KEY_EXISTS` when a copy appeared since the challenge, and the web client fetches a new
  challenge and asks for a new tap.
- Refuses `NOT_SET_UP` for a tap from a passkey with no copy, in a vault that has copies, except on
  a legacy entry, which still opens through its legacy wrapper.
- Refuses `vault.setUpPasskey` unless both challenges are single-use, unspent and bound to the
  `set_up` op and the same credential ID, and the second assertion comes from that credential. A
  setup that stops after one tap stores nothing.
- Destroys the old key store rows of an unlock, a forget, a legacy move and a revoked copy through
  the [backup marks](../../architecture/connectors/vault.md#locked-entries) that today's lock and
  unlock use.
- Raises the oldest reader in the migration that adds these tables, so a release that cannot open a
  vault-wrapped entry refuses to start on the database.

The web client:

- Derives a copy's wrapping key with HKDF-SHA256 from the PRF output, the vault salt and the
  credential ID, so a copy moved to another passkey fails to open.
- Wraps an entry key under the vault lock key with the entry's ID as associated data, so a wrapped
  key moved to another entry fails to open.
- Holds the vault lock key and the PRF output only within one call, and never stores either.
- Unwraps each `copy` and `wrappedEntryKey` it built and compares the result before it sends them,
  so it never stores a value that fails to open.
- Makes the vault lock key and sends `copy` on the first locked call in a vault with no copy.
- Offers setup on `NOT_SET_UP`, and names the passkeys with `hasLockCopy` in every `NO_PRF` and
  `NOT_SET_UP` message, with a link to the passkeys page.

Legacy entries:

- A tap on an entry with legacy wrappers asks for PRF output on both salts, `first` on the vault
  salt and `second` on the entry salt. The web client opens the legacy wrapper and sends the wrapped
  entry key, with `copy` when the vault has no lock key yet. The server stores it and removes the
  legacy wrappers in the call's own transaction.
- A legacy entry tapped by a passkey with no lock copy, in a vault that has copies, opens through
  its legacy wrapper and stays legacy.
- The vault list marks each legacy entry, so you can tap it with a set-up passkey to move it.

Revoking a passkey, from the web client or the host:

- Destroys its copy, drops every held entry key it approved, and returns each action waiting on such
  a key to a hold for a fresh tap. A secret read inside an attempt that already runs refuses once
  its approving credential is revoked.
- Refuses with today's `PASSKEY_NEEDED` while the passkey holds the vault's last copy and an entry
  that isn't forgotten is locked under the vault lock key. With no such entry, the revoke goes
  ahead.
- Keeps today's per-entry refusal for a passkey that holds the last legacy wrapper of an entry.
- Keeps both refusals while the vault is off.

## Designer's calls and assumptions

- **The web client unwraps the vault lock key, and the server never sees it.** A server that sees
  the vault lock key during a tap could read every locked entry, where today a tap gives it one
  entry's key. Unwrapping on the server would need less client code.
- **Each entry keeps its own key, wrapped under the vault lock key.** The server then needs only
  that one key for a call, and unlocking one entry touches no other.
- **A passkey gets its copy in a separate setup after it registers.** The registration tap's
  challenge binds only `{ kind: 'register' }`, and the server spends it before the new credential
  exists, so it cannot authorise a copy for that credential. Asking for PRF output at registration
  would save a tap, and some authenticators return none there.
- **`hasLockCopy` replaces a richer lock state.** The server never sees a PRF output, so it cannot
  tell a passkey with no PRF from one that was never set up.
- **Legacy entries move on their next tap.** No migration can move them ahead of time, because only
  a tap opens a legacy wrapper.
- **The contract change ships as a declared break.** The web client and the server change together
  in one release, as [Past a declared break](../../runbooks/upgrades.md#past-a-declared-break)
  describes.
- **Assumes a passkey returns PRF output for both `first` and `second` in one assertion.** The
  WebAuthn PRF extension defines both inputs. Before building the legacy move, the builder taps a
  passkey with both salts in Chrome and checks `prf.results.second`. When it is absent, the move
  takes 2 taps, one per salt.

## Accepted risks

- **A passkey without a copy can't open entries until you set it up.** You see `NOT_SET_UP` with the
  names of the passkeys that can, and setup takes 2 taps.

## Builder decides

- The names of the tables, events and indexes, and the migration number.
- The wire format of a wrapped value, and the HKDF info string.
- How the passkeys page shows `hasLockCopy`, and the wording of each message.
- Whether the web client runs setup right after a registration, or when the passkey first meets a
  locked entry.

## Out of scope

- Which entries get locked, and whether nixie suggests locking one.
- Removing the legacy path once no legacy entry is left.
- A backup taken before an entry was locked. It holds the entry's secret under the deployment key,
  as [locked entries](../../architecture/connectors/vault.md#locked-entries) describes, and this
  design changes nothing about it.

## Open questions

- **For the owner: is a one-time 2-tap setup per passkey acceptable?** The outcome says any passkey
  opens any locked entry. With this design, a passkey does so after its setup, and a passkey without
  one sees `NOT_SET_UP`. Until then, the design keeps the setup.
  [GEO-2959](https://linear.app/zgeoff/issue/GEO-2959)
- **For the owner: should revoking a passkey with a copy replace the vault lock key?** A revoked
  passkey's copy can survive in an old key store backup. Someone with that backup, its recovery key
  and the revoked passkey could then open the vault lock key, and with it every entry key wrapped
  under it, including entries locked after the revoke if they also get those wrapped keys. Replacing
  the key on each revoke keeps entries locked after the revoke out of reach. Entries in that old
  backup stay exposed either way, and every other passkey needs setup again after a replace. Until
  then, a revoke removes the copy and keeps the key.
  [GEO-2959](https://linear.app/zgeoff/issue/GEO-2959)
- **For the owner: should forgetting a locked entry need a fresh tap bound to that entry?** A forget
  passes today with a passkey assertion or an open passkey window, so a stolen session inside a
  window can erase a locked entry. The recommendation is a fresh tap. Until then, a forget keeps
  today's check. [GEO-2959](https://linear.app/zgeoff/issue/GEO-2959)
- **For the owner: should the vault offer a recovery code that opens the vault lock key?** Losing
  every passkey with a copy strands every locked entry, and you can't always save a lost secret
  again. Until then, there is none. [GEO-2959](https://linear.app/zgeoff/issue/GEO-2959)
