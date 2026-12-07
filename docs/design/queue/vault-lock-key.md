# One lock key for the vault

- **Status:** draft

Today you choose the passkeys for each locked entry, and nixie never says which ones can open it.
This design gives the vault one lock key, and gives each of your passkeys one copy of it. A tap from
any passkey with a copy locks, opens or unlocks any locked entry. A passkey gets its copy while you
add it, in the 2 prompts that adding a passkey already takes. Your browser unwraps the lock key, so
the server still sees only the key of the one entry a tap opens.

The owner reads this design to sign it off, and a builder reads it to build
[GEO-2959](https://linear.app/zgeoff/issue/GEO-2959). Read
[Locked entries](../../architecture/connectors/vault.md#locked-entries) for what is built. This
design changes only what it names.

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
  unwrapped.
- A **lock copy** is the vault lock key wrapped for one passkey, under a key derived from that
  passkey's PRF output.
- The **vault salt** is one random 32-byte value per vault, the PRF input for every lock copy.
- An **entry key** is the AES-256-GCM key that seals one locked entry's secret, as today's secret
  key does.
- A **legacy wrapper** is an entry key wrapped for one passkey under the entry's own salt, as built
  before this design.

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

Adding a passkey gives it a lock copy in the same 2 prompts. The tap that allows the new passkey
opens the vault lock key in the web client, and the prompt that makes the passkey returns its PRF
output:

```ts
const challenge = await client.passkeys.challenge({ for: { kind: 'register' } });
// → { options, prfSalt: 'q1Vf…', lock: { copies: […], entryKey: null, legacy: null } }
//   `prfSalt` and `lock` are present when the vault has a lock copy

const issued = await client.passkeys.registrationOptions({ passkey });
// → { options, prfSalt: 'q1Vf…' } // the web client asks the new passkey for PRF output on it

await client.passkeys.register({
  clientActionID,
  response,
  copy: 'Vx0…', // the vault lock key wrapped for the new passkey; absent when the web client has none
});
```

A passkey that left registration without a copy gets one from `vault.setUpPasskey`. The challenge is
`{ kind: 'locked_answer', op: 'set_up', credentialID }`, and it lists only that credential in
`allowCredentials`:

```ts
await client.vault.setUpPasskey({
  credentialID: 'cr_7e', // the passkey to set up
  passkey, // tap from cr_7e
  copy: 'Vx0…', // the vault lock key wrapped for cr_7e by the web client
});
// → {}; a second setup replaces cr_7e's copy
```

A forget of a locked entry takes a fresh tap bound to that entry. The challenge is
`{ kind: 'locked_answer', op: 'forget', account }`, the call sends no entry key, and no passkey
window covers it:

```ts
await client.vault.forget({ account, passkey });
// → { error: 'PASSKEY_REQUIRED' } for a locked entry without that tap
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

- Makes the vault salt in a write transaction the first time a challenge or `registrationOptions`
  returns it, and never changes it.
- Checks the passkey assertion and its binding as it does today. On an approval answer it then
  checks `ENTRY_CHANGED` as today, and then refuses `KEY_MISMATCH` when the entry key fails to open
  the sealed secret. It changes nothing on any refusal.
- Holds an approved action's entry key in memory only, for one attempt and at most 2 minutes, as
  today.
- Stores the `copy` of a locked call only when the vault has no lock copy, in the call's own
  transaction. It refuses `LOCK_KEY_EXISTS` when a copy appeared since the challenge, and the web
  client fetches a new challenge and asks for a new tap.
- Stores the `copy` of `passkeys.register` with the new passkey, in the registration's own
  transaction.
- Refuses `NOT_SET_UP` for a tap from a passkey with no copy, in a vault that has copies, except on
  a legacy entry, which still opens through its legacy wrapper.
- Refuses `vault.setUpPasskey` unless the assertion comes from the credential it names and answers a
  `set_up` challenge for that credential.
- Destroys the old key store rows of an unlock, a forget, a legacy move, a replaced copy and a
  revoked copy through the [backup marks](../../architecture/connectors/vault.md#locked-entries)
  that today's lock and unlock use.

The web client:

- Derives a copy's wrapping key with HKDF-SHA256 from the PRF output and the vault salt.
- Never stores the vault lock key or a PRF output. It holds the vault lock key within one call, or
  from the tap that allows a new passkey until that registration ends.
- Unwraps each `copy` and `wrappedEntryKey` it built and compares the result before it sends them,
  so it never stores a value that fails to open.
- Makes the vault lock key and sends `copy` on the first locked call in a vault with no copy.
- While it adds a passkey, asks for PRF output on the vault salt in both prompts. When the new
  passkey returns none at creation, it registers the passkey without a copy, asks that passkey for
  one more tap, and calls `vault.setUpPasskey`.
- Offers setup on `NOT_SET_UP`: one tap from a passkey with a copy, which it uses only to unwrap the
  vault lock key, then the tap that `vault.setUpPasskey` sends.
- Names the passkeys with `hasLockCopy` in every `NO_PRF` and `NOT_SET_UP` message, with a link to
  the passkeys page.

Legacy entries:

- A tap on an entry with legacy wrappers asks for PRF output on both salts, `first` on the vault
  salt and `second` on the entry salt. The web client opens the legacy wrapper and sends the wrapped
  entry key, with `copy` when the vault has no lock key yet. The server stores it and removes the
  legacy wrappers in the call's own transaction.
- A legacy entry tapped by a passkey with no lock copy, in a vault that has copies, opens through
  its legacy wrapper and stays legacy.

Revoking a passkey, from the web client or the host:

- Destroys its copy, and keeps the vault lock key.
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
- **Adding a passkey sets it up.** A passkey that can approve every other call in nixie gets vault
  access without a choice of yours. A separate setup step after each registration would ask for 2
  more taps and a decision.
- **The server checks no second passkey before it stores a copy.** Only a client that holds the
  vault lock key can build a copy that opens, so a tap from a passkey with a copy would prove
  nothing more to the server. `vault.setUpPasskey` replaces a copy, so a passkey whose copy fails to
  open is set up again.
- **A revoke keeps the vault lock key.** A new key on each revoke would leave every other passkey
  without a copy until you set each one up again.
- **A forget of a locked entry takes a fresh tap.** An erased secret can't be brought back, and a
  forget in an open passkey window shows you no prompt.
- **`hasLockCopy` replaces a richer lock state.** The server never sees a PRF output, so it cannot
  tell a passkey with no PRF from one that was never set up.
- **Legacy entries move on their next tap.** No migration can move them ahead of time, because only
  a tap opens a legacy wrapper.
- **The contract change ships as a declared break.** The web client and the server change together
  in one release, as [Past a declared break](../../runbooks/upgrades.md#past-a-declared-break)
  describes.
- **Assumes a passkey returns PRF output when it is created.** The WebAuthn PRF extension lets a
  registration carry `eval`, and an authenticator may answer with `enabled` alone. Before building
  the add flow, the builder creates a passkey in Chrome with `prf.eval.first` and checks
  `prf.results.first`. When it is absent, the web client asks the new passkey for one more tap, as
  the constraints say.
- **Assumes a passkey returns PRF output for both `first` and `second` in one assertion.** The
  WebAuthn PRF extension defines both inputs. Before building the legacy move, the builder taps a
  passkey with both salts in Chrome and checks `prf.results.second`. When it is absent, the move
  takes 2 taps, one per salt.

## Accepted risks

- **A passkey without a copy can't open locked entries until you set it up.** This reaches you for a
  passkey you added with a host code, a passkey that was live before the vault's first lock, and a
  passkey you allowed with one that had no copy. You see `NOT_SET_UP` with the names of the passkeys
  that work, and the setup it offers takes 2 taps.
- **A revoked passkey's copy can survive in an old key store backup.** Someone who holds that
  backup, its recovery key and the revoked passkey together can open the vault lock key, and with it
  each entry key they also hold. You know the passkey is lost when you revoke it, and you put it
  right by changing the secrets of your locked entries.
- **An older release that starts on the migrated database can't open a locked entry.** You see each
  locked call fail, and the upgrade to the release with this design puts it right.
- **A wrapped key that the server returns for the wrong passkey or entry fails to open.** You see
  `KEY_MISMATCH` or a failed unwrap, and nothing is stored or revealed.

## Builder decides

- The names of the tables, events and indexes, and the migration number.
- The wire format of a wrapped value, the HKDF info string and the associated data of each wrap.
- How the passkeys page shows `hasLockCopy`, and the wording of each message.
- Whether the first tap of a later setup answers a challenge of its own or shares one.

## Out of scope

- Which entries get locked, and whether nixie suggests locking one.
- Removing the legacy path once no legacy entry is left.
- What a revoke does to an approval that a passkey already answered. A held entry key lives for one
  attempt and at most 2 minutes, as built.
- A backup taken before an entry was locked. It holds the entry's secret under the deployment key,
  as [locked entries](../../architecture/connectors/vault.md#locked-entries) describes, and this
  design changes nothing about it.

## Open questions

- **For the owner: should the vault offer a recovery code that opens the vault lock key?** Losing
  every passkey with a copy strands every locked entry, and you can't always save a lost secret
  again. Until then, there is none. [GEO-2959](https://linear.app/zgeoff/issue/GEO-2959)
