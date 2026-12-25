# The vault's locks

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0080](../../decisions/0080-the-vault-owns-the-passkey-locks.md)
- **Read with:** [the vault](vault.md), whose part this is, [secrets](../core/secrets.md), which
  keeps the sealed values, and [devices and taps](../core/devices-and-taps.md), which owns the
  passkeys

You can lock a password or a card so that nixie can't open it without your passkey. If you lose
every passkey, the recovery code still opens what you locked. The vault makes the locks and holds
their keys. An app that leaves the vault out has no table, operation, worker or page of a lock.

## Shape

```mermaid
flowchart LR
  passkey[your passkey] --> browser[your browser]
  code[recovery code] --> browser
  browser -->|"opens the private half, then one lock's key"| tapkey[key of one lock]
  tapkey -->|with the tap| vault
  vault -->|"the key, for one action"| secrets[secrets service]
  secrets -->|"value, for one action"| fill[page fill]
  fill --> page[the approved site]
```

## Behaviours

| What v1 does                                                    | v2          | v1 test to carry across, or the reason for a change                                                                                                                                                                                                             |
| --------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Locks an entry so that only your passkey opens it               | kept, built | `it leaves no key store row that opens the secret without the entry key`                                                                                                                                                                                        |
| Refuses to end the last passkey that opens a locked entry       | kept, built | The vault answers devices in the write that ends it. A host code may still end them all, because the recovery code opens the lock                                                                                                                               |
| Opens the lock with a recovery code, and replaces that code     | kept, built | `it opens a recovery copy with the code and the salt that wrapped it`, `#replaceRecoveryCode replaces the recovery copy and destroys the old one`, `#replaceRecoveryCode refuses the second of 2 replacements whose challenges returned the same recovery copy` |
| Gives a new passkey its copy as it is added                     | kept, built | `#register keeps one copy and one key when the same registration is sent twice`                                                                                                                                                                                 |
| Removes the key pair with its last copy, when nothing is locked | kept, built | `#revoke of the last copy removes the public key and the recovery copy while no entry is sealed`                                                                                                                                                                |
| Holds the key of a tap for one action, for 2 minutes, in memory | kept, built | `it gives the key back to the action it was held for and to no other`, `it finds no key once the tap lifetime has passed`                                                                                                                                       |
| Drops that key on a pause, a stop and a refusal                 | kept, built | `it drops the key of an action whose task paused and resumed before the sweep read it`, `it drops the key of an action that a stop cancelled`                                                                                                                   |
| Makes a backup due when a lock changes                          | kept, built | `it writes the record that makes a backup due, with the cause lock`                                                                                                                                                                                             |

## Contracts

### The lock

Your browser makes one key pair for all of nixie, RSA of 3072 bits. It encrypts the private half
once for your passkey and once for a recovery code. nixie keeps those copies and the public half.
When you lock secrets, nixie makes a new key for them, seals the values under it, and seals that key
to the public half.

```ts
await vault.entries.lock(tx, [numberRef, expiryRef, codeRef]); // → { lockID }. One tap then opens all three
await vault.entries.unlock(tx, numberRef); // unlocks the three. Needs the key of this action's tap

// Yours alone. Each takes a fresh tap, and copy and recoveryCopy are secret input.
await act('vault.set-up-lock', { publicKey, passkeyID, copy, recoveryCopy });
await act('vault.add-lock-copy', { publicKeyDigest, passkeyID, copy });
await act('vault.replace-recovery-copy', {
  publicKeyDigest,
  replaces: recoveryVersion,
  recoveryCopy,
});

// Yours alone too, and a read, so it takes no tap. lock is secret output, so the log keeps no copy.
await act('vault.read-lock', {});
// → { lock: { salt, publicKey, publicKeyDigest, copies: [{ passkeyID, copy }], recoveryCopy, recoveryVersion, locked: 2 } }
// lock is null until you set up locks

// secrets.reveal takes a fresh tap. The page sends it, and vault.read-lock, with no `clientActionID`,
// because nixie keeps no answer that a second try could get.
```

### What a tap opens

```ts
// The distribution says what each operation opens. A missing line opens nothing.
const vault = createVault({
  clock,
  isPasskeyLive: signedIn.isPasskeyLive,
  hasPasskeyEnded: signedIn.hasPasskeyEnded, // no for one that nixie holds no record of
  readAskedAction: ports.readAskedAction, // finds an action, or the one behind a card
  readActionWork: ports.readActionWork, // says whether an action ended, and what it works for
  opens: { 'wallet.pay': wallet.readRefsToOpen }, // WiredReadPort<[input: unknown], readonly string[]>
});
const secretsService = secrets.create({ alsoKnown, keyHolder: vault.keyHolder });

// For the web server. For kernel.answer, these are the needs of the card's action.
const needs = await vault.readLockNeeds(wired, { operation, input });
// → { salt, copies: [{ passkeyID, copy }], opens?: { keyID, sealedKey }, for: { actionID } | 'this-call' } or null
// keyID is the ID of the lock

await vault.runWithTapKey(readPorts, { keyID, key, passkeyID }, needs.for, async (noteAction) => {
  const result = await you.act(operation, input, { presence, onStarted: noteAction });
  return isNewAndDone(foundBefore, result); // the web server's one test. false drops the key that this call brought
});
// → { kind: 'ran' } or { kind: 'refused' }, for a key that opens nothing of that lock

// For the web server too, when you add a passkey.
await vault.readLockCopies(wired); // → { salt, copies } or null while no locks are set up
```

The browser opens the private half with the passkey, uses it to open the key of that one lock, and
sends that key beside the tap. `opens` is left out for the three operations that change the lock,
because they open no locked secret.

### What devices asks

```ts
// Each runs in the write that adds or ends the passkey.
const passkeyHooks = vault.passkeyHooks;
passkeyHooks.onAdded(wired, { passkeyID, allowedBy, keyCopy });
// allowedBy: the passkey whose tap allowed it, or null. keyCopy: { publicKeyDigest, copy }, or left out
passkeyHooks.onEnd(wired, passkeyID);
passkeyHooks.readNeeds(wired, passkeyID); // → ['2 locked secrets']. Anything in it refuses the end
```

### What is stored

```ts
// All on one kind of subject, vault.lock. While the vault is in the app, only the vault can forget it.
type NewLockEvents = {
  'vault.lock-set-up': { publicKeyDigest: string }; // sealed: the public key and the salt
  'vault.recovery-copy-set': { version: number }; // sealed: the copy
  'vault.lock-copy-added': { passkeyID: string }; // sealed: the copy
  'vault.lock-made': { lockID: string }; // sealed: the lock's key, sealed to the public half
};
```

A locked value is the next version of its secret, which
[secrets](../core/secrets.md#a-value-that-only-its-key-opens) stores as sealed under a key ID. The
lock's ID is that key ID.

## Two cases against the contract

**Losing every passkey.** You sign in with a host code, add a passkey and end all the others. The
key pair and its recovery copy stay, because a password is locked. The page says that this passkey
opens no locked secret, and asks for the recovery code. The browser opens the private half with the
code, encrypts the private half for the new passkey, and opens that copy once to check it. It sends
the copy with a fresh tap. The password opens.

**Paying with a locked card.** The card shows the shop, the payment company's site and €41.20. Your
approval takes a fresh tap, and the browser sends the key of the card's lock with it. The attempt
calls the fill with its own context. The secrets service finds the shop and the frame in the
approved action, and the browser reports the same two. The vault gives the key of the card's lock,
and the three values are typed. When nixie restarts before the attempt, the key is gone. The fill
types nothing, and the card asks for your passkey again.

## Constraints

### The key pair

- nixie never receives the private half, and refuses a public key that isn't RSA of 3072 bits or
  more.
- `set-up-lock` is refused while something still needs the existing key pair, or may need it.
- The key pair and its recovery copy stay while anything is locked, with or without a passkey copy.
  They go when nothing is locked and no passkey has a copy.
- When a passkey ends, or the vault removes or unlocks a secret, a pair that nothing needs any more
  goes in the same write, with its recovery copy. When you forget the last locked secret, the forget
  wakes a worker, which checks both conditions and ends the pair and its copy in one write. The
  worker waits in a pause and in a restored store. `set-up-lock` itself ends a pair that nothing
  needs, so you can set up locks again without waiting for the worker.
- While the projection of the secrets or of the locks lacks an event, nixie keeps each lock's key
  and the key pair, because a secret that seems gone may still be locked. After a start that
  rebuilds the projection and skips nothing, the worker ends a pair that nothing needs.
- `set-up-lock` is refused while the projection of the locks lacks an event and shows no pair,
  because a pair may come back beside the new one. The refusal says that a record is missing, never
  that locks are set up.
- A forget of a locked secret can leave the key of its lock, sealed and with nothing to open.
- `add-lock-copy` takes a copy only for a live passkey. It and `replace-recovery-copy` name the
  public key's digest, and the second also names the version it replaces. A stale one changes
  nothing.
- The browser opens each new copy once before it sends it. It shows a recovery code only after it
  has read back the stored copy and found it the same.
- A new passkey gets its copy in the write that stores it, when the passkey that allowed it holds
  one. Any other gets it through `add-lock-copy`, and the page lists each live passkey with none.
- When a passkey ends, its copy goes in the same write. When it ended while the app left the vault
  out, its copy counts for nothing once the vault is back, and a worker forgets it. A passkey that
  nixie holds no record of keeps its copy, because the record may come back. You can't end the last
  one with a copy while anything is locked. You can with a host code and `endsOthers`.
- A session gets the copies only when it is unlocked and of the first kind. Every copy is encrypted.
- The salt is made once and kept with the key pair, so you can still open each lock after nixie's
  own keys change.

### Locking and opening

- `lock` is refused with no key pair, and when no live passkey has a copy. Only a secret that is
  typed into a page can be locked, and never one that a sign-in renews. Both limits hold for a `put`
  with `lockWith` and for new sites of a locked secret. The import from v1 takes a locked secret
  only when it is typed into a page.
- Every ref under a lock is the vault's own. Removing one removes its value alone, and the lock's
  key goes with the last.
- Locking forgets the value that nixie could open, and takes it off the scrub's list. The action
  that first gave nixie the value keeps nothing of it, not even a digest, because its feature marks
  that field as [secret input](../../architecture/actions.md#secret-fields).
- An operation opens one lock at most. When its refs have two, it is refused.
- A tap's key opens one lock, for one action, within 2 minutes. `apply` may read the key and leave
  it for the action's fill. The first fill uses it up. A fill opens only the secrets that the
  action's line in `opens` names, and refuses any other under the same lock.
- The key is dropped when the action isn't approved or ends, when its secret changes, when its
  passkey ends, on a pause of the work, on a stop, and at a restart. A resume doesn't bring it back.
- While all of nixie is paused, or restored and not yet resumed, the action that your tap starts
  still uses its key in `apply`. So you can reveal, unlock, add or replace a locked secret then. An
  action that waits on a card loses the key, and so does a fill. A hold on the action's own work
  takes the key even from the action that your tap starts.
- Each held key carries the passkey of its tap, which the web server takes from the verified
  presence. A key whose passkey has ended is refused when it is offered and when a fill opens it.
- A request that ends without approving drops the key it brought, and no other.
- The vault adds the line for `secrets.reveal` itself, from the `ref` in its input. A reveal of a
  locked secret uses the key of its own tap, in `apply`. Without that key it is refused, and shows
  nothing.
- A key that doesn't open its lock refuses the request, and changes nothing.
- `put` takes `lockWith` only for a new secret, and only when it names a secret that the vault
  keeps. Any other is refused, so nixie never keeps a value open that was meant to be locked.
- `put` with `lockWith` of a locked secret needs the key of this action's tap. Without it, the
  action fails and keeps nothing.
- nixie can't tell whether a locked value is too short to scrub, so the list says that its length is
  unknown. The list gives no fingerprint either, because nixie could try each short value against
  the fingerprint.
- A lock, an unlock, a new value, a removal, a replaced recovery copy and a removed passkey copy
  each forget what they replace, so each makes a backup due.

### Bringing in a lock

- The vault's `importLocks` brings in the public key, the salt and the recovery copy of an earlier
  nixie, with the key of each locked secret, sealed to the public half. The salt is the one that the
  earlier nixie used with the recovery code.
- NEW: it also takes the copy of the private half for each passkey that came along, under the
  passkey's new ID, so that passkey still opens your locked entries. The passkeys come in first, as
  [the import from v1](import-from-v1.md) says. `LocksImport` gains a field for the copies.
- It refuses a lock with no recovery copy, a secret with no key, and a public key that `set-up-lock`
  would refuse. It names the secret's label, and says to unlock it in the earlier nixie first.
- A passkey without a copy opens nothing yet, such as one that you add at a new address. You give it
  a copy with the recovery code, as after losing every passkey.

### Secrets and the vault

- The vault makes each lock's key, seals its own secrets under it, and stores the key sealed to the
  public half, all in one write.
- Secrets asks the vault for the key of one action, and gets the key or nothing. The vault never
  asks secrets for a value, and no other feature can ask the vault for a key.
- Only secrets that the vault keeps can be locked. A feature such as [the wallet](wallet.md) gets a
  sealed card from the vault, and never locks one.
- An app can leave any feature out, and v1 could switch the vault off. With the vault left out, a
  store that already holds a locked secret keeps it. nixie refuses to show it or to type it, and
  opens it again once the vault is back.
- With the vault left out, `kernel.forget` takes a part of a lock like any other record of a feature
  that is gone. When you forget the key of a lock, what is under it never opens again, also once the
  vault is back.
- With the vault left out, nixie gives no warning when you remove the last passkey that opens a
  lock, because no other feature reads the vault's records. The recovery code still opens the lock.
- An app that has the vault and leaves out `passkeyHooks` doesn't compile. The vault needs
  `isPasskeyLive` and `hasPasskeyEnded`, and `createDevices` gives them only to an app that passes
  the hooks. An app without the vault passes none.
- The distribution keeps each event of the vault out of the scrub and out of an export of the log,
  because a part of a lock opens nothing once a piece is cut.

### What holds each promise

| Promise                                                                | Test                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No stored value of a lock opens without a passkey or the recovery code | `it leaves no key store row that opens the secret without the entry key`                                                                                                                                                                               |
| A tap's key serves one action                                          | `it gives the key back to the action it was held for and to no other`, `it opens a locked password once for one tap, so a second fill of the attempt asks you`                                                                                         |
| A stop, a crash and a wait each lose the key                           | `it drops the key of an action that a stop cancelled`, `it asks again after a restart dropped the key of a sign-in that waits`, `it finds no key once the tap lifetime has passed`                                                                     |
| A locked or signed-out browser reads nothing of your locks             | `it reads your locks for your own open browser alone, and refuses a locked, a signed-out and a read-only one`                                                                                                                                          |
| Reading your locks leaves no copy in the log                           | `it reads the public half and the encrypted copies of your locks with no tap, and the log keeps nothing of them from the read`                                                                                                                         |
| A held browser or a stolen session opens nothing                       | `it refuses a reveal of a locked secret without a key`, `it opens nothing with a key whose passkey ended after the tap`                                                                                                                                |
| The scrub covers a value while it is open                              | `it scrubs an opened password only while it is on the page`                                                                                                                                                                                            |
| The passkey with the last copy can't be removed unseen                 | `it refuses to remove a passkey that something needs, says what, and ends nothing`, `#readPasskeyNeeds names the last live passkey that opens your locks, also beside one that ended unheard`                                                          |
| You can open a locked secret while all of nixie is paused or restored  | `it opens a locked secret with your tap while all of nixie is paused`, `it opens a locked secret with your tap in a restored store before you resume`                                                                                                  |
| Leaving the vault out loses nothing by itself                          | `it refuses to open a locked secret and keeps it while the distribution leaves the vault out, and opens it once the vault is back`, `it opens a locked secret no more once you forgot the parts of its lock while the distribution left the vault out` |
| A passkey that ended while the vault was out opens nothing new         | `it refuses to lock a secret when the only passkey with a copy ended unheard`, `it forgets the copy of a passkey that ended unheard, and keeps the recovery copy while a secret is locked`                                                             |

### What arrives in the middle

| Arrives                | A locked fill                                                                                   | A change to a lock                                                                |
| ---------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| a forget               | The action's words go. A fill under way ends first                                              | One commit, so before it or after it. A worker then ends a pair that nothing uses |
| a pause                | The attempt under way ends. A queued one loses its key at once, and asks again after the resume | is your own action, so it runs                                                    |
| a stop of the work     | A queued one is dropped with its key                                                            | nothing to stop                                                                   |
| a restore              | asks for your passkey again                                                                     | The copy's locks and passkeys stand together                                      |
| a crash or restart     | asks for your passkey again, or ends as unknown after the first key was typed                   | One commit                                                                        |
| a silent service       | The send's own limit ends it                                                                    | reaches nothing                                                                   |
| the same request twice | The key opens once, so a second fill asks again                                                 | A second lock of a locked secret is refused                                       |
| an older store         | has none                                                                                        | `lockID` reads as null                                                            |
| a rule that now denies | The kernel stops it before the attempt                                                          | The rules judge it as any action                                                  |

## Contracts shared with other pieces

| Contract                                                              | Owner                                    | Who uses it                                                      |
| --------------------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| `readLockNeeds`, `runWithTapKey`, `readLockCopies`                    | the vault                                | [the web server](../core/web-server.md), as its `tapKeys` option |
| `readAskedAction`, `readActionWork`                                   | the kernel                               | the vault                                                        |
| `KeyHolder`                                                           | [secrets](../core/secrets.md)            | the vault gives one, and the distribution hands it to secrets    |
| `passkeyHooks`                                                        | [devices](../core/devices-and-taps.md)   | the vault, joined by the distribution                            |
| `isPasskeyLive`, `hasPasskeyEnded`                                    | [devices](../core/devices-and-taps.md)   | the vault                                                        |
| the salt in a passkey's options                                       | the vault gives it, devices passes it on | the browser                                                      |
| `tapLevels` of the three operations, and of all that opens or unlocks | the distribution's rules                 | the vault decides nothing about consent                          |

## Designer's calls and assumptions

- **Secrets asks for a key, and never for a value to be opened.** Turned down: handing the vault the
  sealed value to open, because the vault would then hold the values.
- **A tap sends the key of one lock.** Turned down: sending the private half, which would open every
  locked secret at once.
- **A tap's key lasts 2 minutes.** Without that limit, a payment held by a pause could go out long
  after your tap.
- **Assumes a passkey can give the browser a key** (the WebAuthn PRF extension). The builder tries
  it on each browser that nixie supports. Where it is missing, the page says that this passkey can't
  open locked secrets, and offers another.
- **Assumes that the browser opens a recovery copy that an earlier nixie made.** The builder checks
  v1's key size and the format of its copy first. If they don't fit, the import refuses every locked
  secret.

## Accepted risks

- **A fill asks which secrets its action opens again, after your tap.** When a feature's own record
  changed in between, the fill can open another secret under the same lock. It still goes only to
  its own site, or to the shop you approved.
- **You can lose a locked secret by forgetting its lock while the vault is left out.** It takes a
  forget by hand that names the lock's own ID. nixie doesn't remember which kinds of record a
  feature that is gone protected, because you could then never erase what the feature left behind.
  You reset the password at its site.
- **An app that exports its log after it left the vault out writes the encrypted parts of a lock
  into the file.** They open nothing without your passkey or the recovery code. No app that nixie
  ships exports the log without the vault.
- **A locked value isn't scrubbed from text while its lock is closed.** nixie can't know it. You see
  it only if a site echoes it later.
- **A backup from before a lock still opens the secret** until that backup is pruned. The page says
  so, and you change the password if it matters.
- **If you lose every passkey and the recovery code, you lose what is locked.** The page says so at
  the first lock. You reset those passwords at their sites.
- **An opened value stays in nixie's memory until its tab leaves the page or closes,** also after
  the attempt ends. The page holds the same value for as long.

## Build order

1. The key pair, its copies and the recovery flow, once devices has passkeys and passes the salt.
2. `lock`, `unlock`, and the key of a tap.
3. A [locked fill](../core/page-fills.md), last.

Write this test before any other about locks: lock a password, end every passkey with a host code,
add a new one, type the recovery code, and open the password.

## Done when

- The first test above passes in a real browser with a virtual passkey.
- Two pages that set up a lock at once leave one key pair, and what the first locked still opens.
- A stale recovery copy and a stale passkey copy change nothing.
- An app without the vault starts with no table, operation, worker or page of a lock.
- `secrets.reveal` shows a locked password with its tap's key, and refuses without it.
- A key whose passkey ended after the tap opens nothing.
- After a restart, or a pause and a resume, a queued locked fill types nothing and asks again.
- While all of nixie is paused, or restored and not yet resumed, `secrets.reveal` shows a locked
  password with its tap's key.
- Unlocking and replacing the recovery code each make a backup due.
- No event, action, log line or error holds an opened value, a tap's key or a recovery code.
- The v1 tests named in the table pass under their titles.

## Builder decides

- How the salt is made, and the form of the recovery code.
- The table layout, the wording of each refusal, and the names of internal functions, files and
  tests.

## Out of scope

- What [the vault](vault.md) and [the wallet](wallet.md) show, and which of their acts always ask.
- How a value is typed into a page, which [page fills](../core/page-fills.md) own.
