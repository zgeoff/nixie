# One lock key for the vault

- **Status:** agreed

Today a lock takes a passkey tap, and only the passkeys you chose for an entry open it. In this
design, locking an entry is a button with no tap. A passkey comes up only when you open a locked
entry: to reveal it, unlock it, change its secret or approve a call on it. Any of your passkeys
opens any locked entry.

The vault gets one key pair. The server holds the public key and seals each new lock to it. Each
passkey holds a copy of the private key, which only that passkey's tap opens, and only in your
browser. The server still sees only the key of the one entry a tap opens.

At the first lock, nixie shows you a recovery code once. When no passkey with a copy is left, you
type the code to set up a passkey again.

The owner reads this design to sign it off, and a builder reads it to build
[GEO-2959](https://linear.app/zgeoff/issue/GEO-2959). Read
[Locked entries](../../architecture/connectors/vault.md#locked-entries) for what is built. This
design changes only what it names.

## Shape

```mermaid
flowchart LR
  lockButton["vault.lock, no tap"] --> server["server"]
  server -->|"seals a new entry key to the public key"| sealed["sealed entry key"]
  challenge["passkeys.challenge"] -->|"vault salt, private key copies, sealed entry key"| browser["web client"]
  sealed --> challenge
  tap["passkey tap, PRF on the vault salt"] --> browser
  browser -->|"opens its copy, then the entry key"| open["vault call with the entry key"]
  open --> secret["sealed secret"]
```

## Terms

- The **lock key pair** is one public and private key pair for the whole vault. The server holds the
  **lock public key**. Only the web client holds the **lock private key** unwrapped.
- A **lock copy** is the lock private key wrapped for one passkey, under a key derived from that
  passkey's PRF output.
- The **vault salt** is one random 32-byte value per vault, the PRF input for every lock copy.
- The **recovery code** is 32 random bytes that the web client makes and shows you once, as text.
  The **recovery copy** is the lock private key wrapped under a key derived from the code.
- An **entry key** is the AES-256-GCM key that seals one locked entry's secret, as today's secret
  key does. The server stores it only sealed to the lock public key.
- A **legacy entry** is an entry locked before this design, whose entry key is wrapped for each of
  its passkeys under the entry's own salt.

## Contracts

A lock takes no passkey and no tap. The server makes the entry key, seals the secret under it, seals
the entry key to the lock public key, and drops the entry key:

```ts
await client.vault.lock({ account });
// → { backup } as today, or { error: 'NO_LOCK_KEY' } while the vault has no lock key pair
```

The first lock in a vault makes the lock key pair, which takes 1 tap, once. On `NO_LOCK_KEY` the web
client asks for a tap from any passkey, makes the key pair and the recovery code, and sends the
public key with that passkey's copy and the recovery copy. It then shows you the recovery code and
calls `vault.lock` again:

```ts
const challenge = await client.passkeys.challenge({
  for: { kind: 'locked_answer', op: 'set_up' },
});
// → { options, prfSalt: 'q1Vf…', lock: { publicKey: null, copies: [], recoveryCopy: null } }

await client.vault.setUpPasskey({
  passkey, // the tap; the server stores the copy for the passkey that answered
  copy: 'Vx0…', // the lock private key wrapped for that passkey by the web client
  publicKey: 'MIIB…', // only on the call that makes the lock key pair
  recoveryCopy: 'Rb4…', // with `publicKey`, always: the lock private key wrapped under the code
});
// → {}; a second setup of a passkey replaces its copy, or { error: 'LAST_COPY' } when that
//   copy is the vault's only one
```

A `set_up` challenge carries the recovery copy, and no other challenge does. To set up a passkey
when no passkey with a copy is at hand, you type the recovery code. The web client opens the
recovery copy with it, and the passkey's tap sends `vault.setUpPasskey` as above.

A tap from a passkey with a copy makes a new recovery code, which replaces the old one:

```ts
// the challenge is { kind: 'locked_answer', op: 'recovery_code' }
await client.vault.replaceRecoveryCode({ passkey, recoveryCopy: 'Tm9…' });
// → {}
```

The challenge for a call that opens a locked entry carries what the web client needs to open the
entry key. Every field in it is ciphertext, a salt or a public key, so the server sends it before
the tap:

```ts
const challenge = await client.passkeys.challenge({
  for: { kind: 'locked_answer', op: 'reveal', account },
});
// → {
//     options,
//     prfSalt: 'q1Vf…', // …existing field: now the vault salt
//     lock: {
//       publicKey: 'MIIB…',
//       copies: [{ credentialID: 'cr_9a', wrapped: 'Zk3…' }], // every live passkey's lock copy
//       entryKey: 'Hd8…', // the entry key sealed to the lock public key
//     },
//   }
```

Each call that opens a locked entry sends the entry key in place of the PRF output:

```ts
await client.vault.reveal({ account, passkey, entryKey: 'kR2…' });
await client.vault.unlock({ account, passkey, entryKey: 'kR2…' });
// …the same for vault.update, approvals.answerProposal, approvals.answerLockedHold and
//   approvals.answerUnknownOutcome: `entryKey` replaces `prf`
```

```ts
// vault module
interface OpeningCall {
  // …existing account and passkey; `prf` stays only for a legacy entry
  entryKey?: string; // the entry key's 32 raw bytes, base64url
}

const lockErrors = {
  // …existing errors; NO_PRF, PRF_MISMATCH and NO_COPY stay for a legacy entry
  NO_LOCK_KEY: { message: 'The vault has no lock key pair yet', status: 409 },
  LOCK_KEY_EXISTS: { message: 'The vault has a lock key pair already', status: 409 },
  KEY_MISMATCH: { message: 'This key does not open the entry', status: 403 },
  LAST_COPY: { message: 'This copy is the only one that opens the vault', status: 409 },
};
```

Adding a passkey gives it a lock copy in the 2 prompts that adding a passkey already takes. The tap
that allows the new passkey opens the lock private key in the web client, and the prompt that makes
the passkey returns its PRF output:

```ts
const challenge = await client.passkeys.challenge({ for: { kind: 'register' } });
// → { options, prfSalt: 'q1Vf…', lock: { publicKey: 'MIIB…', copies: […] } }
//   `prfSalt` and `lock` are present when the vault has a lock key pair

const issued = await client.passkeys.registrationOptions({ passkey });
// → { options, prfSalt: 'q1Vf…' } // the web client asks the new passkey for PRF output on it

await client.passkeys.register({
  clientActionID,
  response,
  copy: 'Vx0…', // the lock private key wrapped for the new passkey; absent when the web client has none
});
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

`vault.addLockPasskey`, its `add_passkey` op and `ALREADY_COPY` go, and so does the `lock` op of
`locked_answer`. Events record the vault salt, the lock public key and each lock copy, and the
projections hold them in these tables. The key store holds the wrapped bytes under each `key_id`:

```text
vault_lock          one row per vault, from the event that makes the salt
  salt              blob     the vault salt, 32 random bytes
  public_key        blob     the lock public key; null until the first setup
  recovery_key_id   text     random key store ID of the recovery copy; null with the public key
vault_lock_copies   one row per passkey with a copy, from the copy's added and removed events
  credential_id     text     the passkey's credential, unique
  key_id            text     random key store ID of the wrapped lock private key
vault entry         …existing fields
  entry_key_id      text     random key store ID of the entry key sealed to the lock public key;
                             null for an unlocked entry or a legacy entry
```

## Constraints

The server:

- Takes `vault.lock` from a signed-in session, with no passkey and no open passkey window.
- Seals an entry key to the lock public key only while a live passkey holds a lock copy, checked in
  the same transaction. `vault.lock` refuses `NO_LOCK_KEY` otherwise.
- Never receives the lock private key, the recovery code or a PRF output on the vault salt.
- Stores a `recoveryCopy` with the `publicKey` of the first setup, and refuses a `publicKey` that
  comes without one.
- Takes `vault.replaceRecoveryCode` only with an assertion from a passkey that holds a lock copy, on
  a `recovery_code` challenge, while the lock public key is the one that challenge returned.
- Makes the vault salt in a write transaction the first time a challenge or `registrationOptions`
  returns it, and never changes it.
- Stores a `publicKey` only when the vault has none, with the copy, in the call's own transaction.
  It refuses `LOCK_KEY_EXISTS` otherwise and changes nothing, and the web client fetches a new
  challenge.
- Stores the `copy` of `vault.setUpPasskey` for the credential whose assertion answered a `set_up`
  challenge, and the `copy` of `passkeys.register` with the new passkey, in the registration's own
  transaction.
- Checks the passkey assertion and its binding on each opening call as it does today. On an approval
  answer it then checks `ENTRY_CHANGED` as today. It then refuses `KEY_MISMATCH` when the entry key
  fails to open the sealed secret, or when the call's key field does not fit the entry. It does not
  fit when the call sends `prf` for an entry sealed to the lock public key, sends `entryKey` for a
  legacy entry, sends both, or sends neither for an entry sealed to the lock public key. A legacy
  entry asked with neither field keeps today's `NO_PRF`. Any refusal changes nothing in the vault.
- Stores a `copy` only while the lock public key is the one that the copy's challenge returned.
  Otherwise `vault.setUpPasskey` refuses `LOCK_KEY_EXISTS`, and `passkeys.register` adds the passkey
  without a copy.
- Refuses `LAST_COPY` for a `vault.setUpPasskey` that replaces the vault's only lock copy, because
  nothing could repair a replacement that fails to open.
- Raises the oldest reader in the migration that adds these tables, as every declared break does, so
  an older release refuses to start on the database.
- Holds an approved action's entry key in memory only, for one attempt and at most 2 minutes, as
  today.
- Destroys the old key store rows of a lock, an unlock, a forget, a legacy move, a replaced copy, a
  replaced recovery copy and a revoked copy through the
  [backup marks](../../architecture/connectors/vault.md#locked-entries) that today's lock and unlock
  use.

The web client:

- Never stores the lock private key, the recovery code or a PRF output. It holds the lock private
  key within one call, or from the tap that allows a new passkey until that registration ends.
- Derives a copy's wrapping key with HKDF-SHA256 from the PRF output and the vault salt.
- Before it sends a `copy`, unwraps it and checks that the private key opens a value sealed to the
  lock public key, so it never stores a copy that fails to open. It checks a `recoveryCopy` the same
  way.
- Makes the recovery code from 32 random bytes, and derives the recovery copy's wrapping key with
  HKDF-SHA256 from the code and the vault salt.
- Shows the recovery code once, after the server stored its recovery copy, and tells you to keep it
  outside your passkey manager.
- While it adds a passkey, asks for PRF output on the vault salt in both prompts. When the new
  passkey returns none at creation, it registers the passkey without a copy, asks that passkey for
  one more tap, and calls `vault.setUpPasskey`.
- When the tapped passkey has no copy in the challenge, says so without calling the server. The
  message names the passkeys with `hasLockCopy` and offers setup: one tap from a passkey with a
  copy, which the web client uses only to open the lock private key, then the tap that
  `vault.setUpPasskey` sends. The setup takes the recovery code in place of the first tap.

Legacy entries:

- A legacy entry keeps today's calls, with `prf` on the entry's own salt, and today's errors.
- When a call opens a legacy entry, the vault has a lock key pair and the tapping passkey has a lock
  copy, the server seals the entry key to the lock public key and removes the legacy wrappers, in
  the call's own transaction. The move keeps the entry's version, so an approval that moves an entry
  still matches it. Otherwise the entry stays legacy, and an unlock moves nothing.
- The challenge for a legacy entry is today's challenge, with the entry's salt as `prfSalt` and no
  `lock` field.

Revoking a passkey, from the web client or the host:

- Destroys its copy, and keeps the lock key pair while another passkey holds a copy.
- Removes the lock public key and the recovery copy with the vault's last copy, so the next lock
  makes a new lock key pair and a new recovery code.
- Refuses with today's `PASSKEY_NEEDED` while the passkey holds the vault's last copy and an entry
  that isn't forgotten is sealed to the lock public key. With no such entry, the revoke goes ahead.
- Keeps today's per-entry refusal for a passkey that holds the last legacy wrapper of an entry.
- While the vault is off, refuses for any passkey that holds a lock copy or a legacy wrapper of an
  entry that isn't forgotten, as today's guard does for a wrapper, because nothing runs then that
  could destroy a copy's key.

## Decisions

- **The vault has a recovery code.** Without one, losing every passkey with a copy strands every
  locked entry, and you can't always save a lost secret again.

## Designer's calls and assumptions

- **The recovery code only sets up a passkey.** With every passkey lost, you add a passkey with the
  host's one-time code, as today, and the recovery code gives that passkey its lock copy. A second
  way to open an entry would need its own checks on every opening call.
- **The recovery code is random, and nothing stretches it.** A slow key derivation protects a
  password that someone could guess. Nobody can guess 32 random bytes, so HKDF is enough.
- **A tap makes a new recovery code.** A code you lost or showed to someone is replaced with 1 tap,
  and the old code then opens nothing the server holds.
- **A revoke of the last lock copy still refuses while an entry is locked.** The recovery code could
  set up a passkey afterwards, but a vault that opens only with a code you may have lost is a worse
  place to leave you than a refusal you answer by adding a passkey first.

- **A lock takes no tap.** Locking only takes access away, and a tap puts it back. A tap on every
  lock would ask you to prove who you are in order to protect something.
- **The first lock takes 1 tap, once.** Only a tap can make a lock copy, and a key pair with no copy
  could never be opened. A server that made the key pair alone would see the private key.
- **The server seals, and only the web client opens.** The server reads the secret of an unlocked
  entry already, so sealing it adds nothing the server can see. A server that saw the lock private
  key during a tap could read every locked entry, where today a tap gives it one entry's key.
- **Each entry keeps its own key, sealed to the lock public key.** The server then needs only that
  one key for a call, and unlocking one entry touches no other.
- **Adding a passkey sets it up.** A passkey that can approve every other call in nixie gets vault
  access without a choice of yours.
- **The server checks no second passkey before it stores a copy.** Only a client that holds the lock
  private key can build a copy that opens. `vault.setUpPasskey` replaces a copy, so a passkey whose
  copy fails to open is set up again.
- **A revoke keeps the lock key pair.** A new key pair on each revoke would leave every other
  passkey without a copy until you set each one up again.
- **A forget of a locked entry takes a fresh tap.** An erased secret can't be brought back, and a
  forget in an open passkey window shows you no prompt.
- **A legacy entry moves only when the tapping passkey has a copy.** A move takes the entry away
  from every passkey without a copy, and the passkey that opened it a moment ago must still open it.
- **The contract change ships as a declared break.** The web client and the server change together
  in one release, as [Past a declared break](../../runbooks/upgrades.md#past-a-declared-break)
  describes.
- **Assumes WebCrypto alone covers the key pair.** RSA-OAEP, ECDH on P-256, HKDF and AES-GCM are in
  the Web Cryptography API, and Bun 1.4.3 runs each of them. Before building, the builder runs the
  chosen scheme in Chrome, Safari and Firefox. The design adds no dependency.
- **Assumes a passkey returns PRF output when it is created.** The WebAuthn PRF extension lets a
  registration carry `eval`, and an authenticator may answer with `enabled` alone. Before building
  the add flow, the builder creates a passkey in Chrome with `prf.eval.first` and checks
  `prf.results.first`. When it is absent, the web client asks the new passkey for one more tap, as
  the constraints say.

## Accepted risks

- **Someone with a stolen session can lock your entries.** Each locked entry asks you for a tap the
  next time nixie uses it, so you notice, and 1 tap unlocks it.
- **A passkey without a copy can't open locked entries until you set it up.** This reaches you for a
  passkey you added with a host code, a passkey that was live before the vault's first lock, a
  passkey you allowed with one that had no copy, a passkey whose extra tap you cancelled, and a
  passkey you were adding while the lock key pair changed. The web client names the passkeys that
  work, and the setup it offers takes 2 taps. A passkey that returns no PRF output never opens a
  locked entry, and the web client says so.
- **A legacy entry opens only with the passkeys it was locked for, until one of them that has a copy
  opens it.** A tap from any other passkey shows today's `NO_COPY` message.
- **A revoked passkey's copy can survive in an old key store backup.** Someone who holds that
  backup, its recovery key and the revoked passkey together can open the lock private key, and with
  it each entry key they also hold. You know the passkey is lost when you revoke it, and you put it
  right by changing each locked entry's password at its site.
- **You lose the recovery code while a passkey still works.** Nothing shows the loss until you look
  for the code. You put it right with 1 tap, which makes a new code.
- **Someone reads your recovery code.** The code opens nothing without a signed-in session, and no
  entry's secret without a passkey tap. You put it right by making a new code. An old key store
  backup still holds the old recovery copy, as it holds a revoked passkey's copy.
- **You lose the recovery code and every passkey with a copy.** Every locked entry is stranded. You
  see each one fail to open, forget it, and save its secret again where its site lets you reset it.

## Builder decides

- The names of the tables, events and indexes, and the migration number.
- The key pair's algorithm and size, the wire format of each wrapped and sealed value, the HKDF info
  string, and what each wrap binds.
- How the passkeys page shows `hasLockCopy`, and the wording of each message.
- How the recovery code reads as text, and where the web client offers a new one.
- Whether the first tap of a later setup answers a challenge of its own or shares one.

## Out of scope

- Which entries get locked, and whether nixie suggests locking one.
- Removing the legacy path once no legacy entry is left.
- What a revoke does to an approval that a passkey already answered. A held entry key lives for one
  attempt and at most 2 minutes, as built.
- A backup taken before an entry was locked. It holds the entry's secret under the deployment key,
  as [locked entries](../../architecture/connectors/vault.md#locked-entries) describes, and this
  design changes nothing about it.
