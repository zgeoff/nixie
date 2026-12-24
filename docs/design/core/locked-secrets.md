# Locked secrets and page fills

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0066](../../decisions/0066-presence-is-opaque-evidence.md)
- **Read with:** [secrets](secrets.md), whose service this is part of, and
  [devices and taps](devices-and-taps.md), which owns the passkeys

You can lock a password or a card so that nixie can't open it without your passkey. Losing every
passkey loses nothing while you have the recovery code. This page also covers typing a secret into a
web page, which is where most locked secrets go.

## Shape

```mermaid
flowchart LR
  passkey[your passkey] --> browser[your browser]
  code[recovery code] --> browser
  browser -->|"opens the private half, then one lock's key"| tapkey[key of one lock]
  tapkey -->|with the tap| secrets[secrets service]
  secrets -->|"value, for one action"| fill[page fill]
  fill --> page[the approved site]
```

## Behaviours

| What v1 does                                                    | v2                 | v1 test to carry across, or the reason for a change                                                                                                                                                                                                             |
| --------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Locks an entry so that only your passkey opens it               | kept, built        | `it leaves no key store row that opens the secret without the entry key`                                                                                                                                                                                        |
| Refuses to end the last passkey that opens a locked entry       | kept, built        | Secrets answers devices in the write that ends it. A host code may still end them all, because the recovery code opens the lock                                                                                                                                 |
| Opens the lock with a recovery code, and replaces that code     | kept, built        | `it opens a recovery copy with the code and the salt that wrapped it`, `#replaceRecoveryCode replaces the recovery copy and destroys the old one`, `#replaceRecoveryCode refuses the second of 2 replacements whose challenges returned the same recovery copy` |
| Gives a new passkey its copy as it is added                     | kept, built        | `#register keeps one copy and one key when the same registration is sent twice`                                                                                                                                                                                 |
| Removes the key pair with its last copy, when nothing is locked | kept, built        | `#revoke of the last copy removes the public key and the recovery copy while no entry is sealed`                                                                                                                                                                |
| Holds the key of a tap for one action, for 2 minutes, in memory | kept, built        | `it gives the key back to the action it was held for and to no other`, `it finds no key once the tap lifetime has passed`                                                                                                                                       |
| Drops that key on a pause, a stop and a refusal                 | kept, built        | `it drops the key of an action whose task paused and resumed before the sweep read it`, `it drops the key of an action that a stop cancelled`                                                                                                                   |
| Makes a backup due when a lock changes                          | kept, built        | `it writes the record that makes a backup due, with the cause lock`                                                                                                                                                                                             |
| Types a card at the shop you approved                           | changed, built     | The card names each payment frame's site, and a fill into any other is refused                                                                                                                                                                                  |
| Forgets the old password once the site's page moves on          | changed, not built | Both stay until a sign-in with the new one works. A site can also move on after it refused                                                                                                                                                                      |

## Contracts

### The lock

Your browser makes one key pair for all of nixie, RSA of 3072 bits. It encrypts the private half
once for your passkey and once for a recovery code. nixie keeps those copies and the public half.
Locking makes a new key for those secrets, seals the values under it, and seals that key to the
public half.

```ts
await kit.uses.cards.lock(tx, [numberRef, expiryRef, codeRef]); // → { lockID }. One tap then opens all three
await kit.uses.cards.unlock(tx, numberRef); // unlocks the three. Needs the key of this action's tap

// Yours alone. Each takes a fresh tap, and copy and recoveryCopy are secret input.
await act('secrets.set-up-lock', { publicKey, passkeyID, copy, recoveryCopy });
await act('secrets.add-lock-copy', { publicKeyDigest, passkeyID, copy });
await act('secrets.replace-recovery-copy', {
  publicKeyDigest,
  replaces: recoveryVersion,
  recoveryCopy,
});

// For the page, through session.readLock(). It is no operation, so no action keeps a copy.
// secrets.reveal takes a fresh tap too. The page sends it with no `clientActionID`, because nixie
// keeps no answer that a second try could get.
await secrets.readLock();
// → { salt, publicKey, publicKeyDigest, copies: [{ passkeyID, copy }], recoveryCopy, recoveryVersion, locked: 2 } or null
```

### What a tap opens

```ts
// The distribution says what each operation opens. A missing line opens nothing.
secrets.create({
  locks: {
    // Left out, nothing can be locked.
    isPasskeyLive: signedIn.isPasskeyLive,
    readAskedAction: ports.readAskedAction, // finds an action, or the one behind a card
    readActionWork: ports.readActionWork, // says whether an action ended, and what it works for
    opens: { 'wallet.pay': wallet.readRefsToOpen }, // WiredReadPort<[input: unknown], readonly string[]>
  },
});

// For the web server. For kernel.answer, these are the needs of the card's action.
const needs = await secrets.readLockNeeds({ operation, input });
// → { salt, copies: [{ passkeyID, copy }], opens: { lockID, sealedKey } | null, for: { actionID } | 'this-call' } or null

await secrets.runWithTapKey({ lockID, key, passkeyID }, needs.for, async (noteAction) => {
  const result = await you.act(operation, input, { presence, onStarted: noteAction });
  return isNewAndDone(foundBefore, result); // the web server's one test. false drops the key that this call brought
});
// → { kind: 'ran' } or { kind: 'refused' }, for a key that opens nothing of that lock
```

The browser opens the private half with the passkey, uses it to open the key of that one lock, and
sends that key beside the tap. `opens` is null for the three operations that change the lock, whose
page needs only the salt and the copies.

### What devices asks

```ts
// Each runs in the write that adds or ends the passkey.
secrets.handlePasskeyAdded(wired, { passkeyID, allowedBy, lockCopy });
// allowedBy: the passkey whose tap allowed it, or null. lockCopy: { publicKeyDigest, copy } | null
secrets.handlePasskeyEnd(wired, passkeyID);
secrets.readPasskeyNeeds(wired, passkeyID); // → ['2 locked secrets']. Anything in it refuses the end
```

### Typing into a page

```ts
// Inside a send's attempt.
const after = await ports.fill({
  attempt: context, // names the action, so nobody else says which tap or which shop
  tab: view.tab,
  values: [{ control: 'E4', value: 'marlow' }], // plain text, typed in the same step
  fields: [{ control: 'E5', secret: kit.uses.passwords.seal(ref) }],
  expect: [{ control: 'E8', text: '€41.20' }], // read just before the first key is typed, and again before the submit
  submit: 'E9',
});
// → { kind: 'filled', hasFilled: true, page: { text } }
// → { kind: 'stopped', hasFilled: false, at: { kind: 'expect', control: 'E8' }, page: { text } }
```

```ts
// The secrets module. The feature that drives the browser gives FillPage.
type FillReport =
  | { kind: 'filled'; hasFilled: true; page: { text: string } }
  | {
      kind: 'stopped';
      hasFilled: boolean; // true from the first key typed, so what follows may have happened
      at: { kind: 'site' | 'control' | 'expect' | 'submit' | 'changed'; control?: string };
      page: { text: string } | null;
    };

type FillPage = (fill: OpenedFill) => Promise<FillReport>;

interface OpenedFill {
  tab: string;
  values: { control: string; value: string }[]; // the ones that aren't secret
  fields: string[]; // the controls that take a secret
  expect: { control: string; text: string }[];
  submit: string;
  signal: AbortSignal;

  // Called once, when every control is found and every expected text matches. The browser says what it
  // found. Secrets checks that, and gives the values, or the reason to stop.
  open(page: {
    origin: string; // of the tab's top page
    controls: { control: string; origin: string; depth: number }[]; // the frame of each field. The top page has depth 0
    left: Promise<unknown>; // settles when the tab leaves this page or closes
    cardGone: Promise<unknown>; // settles when no card field holds a typed value
  }): Promise<
    | { kind: 'opened'; values: { control: string; value: string }[] }
    | { kind: 'stopped'; at: FillReport['at'] }
  >;
}

// As the browser types each field and before the submit, it reads the frames and the controls again. It
// stops with 'changed' when the document or a control is no longer the one it found.

// The distribution joins the two, and hands ports.fill to a feature such as the wallet.
const fill = (request) => vault.unsealing.fillPage(request, computer.fill);
```

A payment's action names the shop and each payment frame:

```ts
destinations: [
  { kind: 'host', id: 'shop.example' },
  { kind: 'payment-frame', id: 'https://pay.example' }, // on the card too
],
```

### What is stored

```ts
// All on one kind of subject, secrets.lock, which a forget from outside secrets refuses.
type NewLockEvents = {
  'secrets.lock-set-up': { publicKeyDigest: string }; // sealed: the public key and the salt
  'secrets.recovery-copy-set': { version: number }; // sealed: the copy
  'secrets.lock-copy-added': { passkeyID: string }; // sealed: the copy
  'secrets.lock-made': { lockID: string }; // sealed: the lock's key, sealed to the public half
};

// A locked value is the next version of its secret, in the event that keeps every value.
type SecretStored = {
  ref: string;
  version: number;
  change: 'created' | 'replaced' | 'withdrawn' | 'locked' | 'unlocked';
  lockID?: string; // sealed instead of the value: the value under the lock's key
};
```

## Two cases against the contract

**Losing every passkey.** You sign in with a host code, add a passkey and end all the others. The
key pair and its recovery copy stay, because a password is locked. The page says that this passkey
opens no locked secret, and asks for the recovery code. The browser opens the private half with it,
encrypts it for the new passkey, and opens that copy once to check it. It sends the copy with a
fresh tap. The password opens.

**Paying with a locked card.** The card shows the shop, the payment company's site and €41.20. Your
approval takes a fresh tap, and the browser sends the key of the card's lock with it. The attempt
calls the fill with its own context. Secrets finds the shop and the frame in the approved action,
the browser reports the same two, and the three values are typed. When nixie restarts before the
attempt, the key is gone. The fill types nothing, and the card asks for your passkey again.

## Constraints

### The key pair

- nixie never receives the private half, and refuses a public key that isn't RSA of 3072 bits or
  more.
- `set-up-lock` is refused while something still needs the existing key pair, or may need it.
- The key pair and its recovery copy stay while anything is locked, with or without a passkey copy.
  They go when nothing is locked and no passkey has a copy.
- When a passkey ends, or a feature removes or unlocks a secret, a pair that nothing needs any more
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
- When a passkey ends, its copy goes in the same write. You can't end the last one with a copy while
  anything is locked. A host code can, with `endsOthers`.
- A session gets the copies only when it is unlocked and of the first kind. Every copy is encrypted.
- The salt is made once and kept with the key pair, so a change of nixie's own keys closes no lock.

### Locking and opening

- `lock` is refused with no key pair, and when no live passkey has a copy. Only a secret that is
  typed into a page can be locked, and never one that a sign-in renews. Both limits hold for a `put`
  with `lockWith` and for new sites of a locked secret. The import from v1 takes a locked secret
  only when it is typed into a page.
- All refs under one lock belong to one feature. Removing one removes its value alone, and the
  lock's key goes with the last.
- Locking forgets the value that nixie could open, and takes it off the scrub's list. The action
  that first gave nixie the value keeps nothing of it, not even a digest, because its feature marks
  that field as [secret input](../../architecture/actions.md#secret-fields).
- An operation opens one lock at most. When its refs have two, it is refused.
- A tap's key opens one lock, for one action, in one fill, within 2 minutes. `apply` may use it
  first. A fill opens only the secrets that the action's line in `opens` names, and refuses any
  other under the same lock.
- The key is dropped when the action isn't approved or ends, when its secret changes, when its
  passkey ends, on a pause of the work, on a stop, and at a restart. A resume doesn't bring it back.
- While all of nixie is paused, or restored and not yet resumed, the action that your tap starts
  still uses its key in `apply`. So you can reveal, unlock, add or replace a locked secret then. An
  action that waits on a card loses the key, and so does a fill. A hold on the action's own work
  takes the key even from the action that your tap starts.
- Each held key carries the passkey of its tap, which the web server takes from the verified
  presence. A key whose passkey has ended is refused when it is offered and when a fill opens it.
- A request that ends without approving drops the key it brought, and no other.
- Secrets adds the line for `secrets.reveal` itself, from the `ref` in its input. A reveal of a
  locked secret uses the key of its own tap, in `apply`. Without that key it is refused, and shows
  nothing.
- A key that doesn't open its lock refuses the request, and changes nothing.
- `put({ lockWith })` of a locked secret needs the key of this action's tap. Without it, the action
  fails and keeps nothing.
- An opened value is held for its tab alone and never joins the scrub's lasting list. The end of the
  attempt, a failure and a stop release it, once the tab has left the page or closed.
- nixie can't tell whether a locked value is too short to scrub, so the list says that its length is
  unknown. The list gives no fingerprint either, because nixie could try each short value against
  the fingerprint.
- A lock, an unlock, a new value, a removal, a replaced recovery copy and a removed passkey copy
  each forget what they replace, so each makes a backup due.

### Page fills

- `attempt` must be one that the kernel started and has not ended.
- The tab's top address is `https`. For a password, its origin and the origin of the field's frame
  are both in the binding. For a card, it has the host of the action's one `host` destination, on
  any port. A card with sites of its own must match those too.
- Secrets compares the shop and the frames as the action wrote them. The rules judged that same
  text, and the card showed it.
- A card field sits in the top page, or in an `https` frame directly under it whose origin the
  action names. A frame that changed since stops the fill with `changed`, and paying again asks you
  again.
- Everything is checked before the first key, and nothing is opened when a check fails.
- A fill of a locked secret with no key throws `NeedsUserError` before it types, and the question
  takes a fresh tap.
- While a card field holds a typed value, the tab gives no picture and takes no click, scroll or
  download. That ends when its card fields are empty or the tab leaves the page.
- While a tab holds a locked password that nixie typed, it gives no picture until it leaves the
  page, because the page can show the password on a button press. A typed password that isn't locked
  stops no picture, click, scroll or download.
- When the browser reports before the opening it asked for is done, the opening gives nothing and
  leaves the key.
- What a page sends is searched for each value typed in it, until the tab leaves the page.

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

| Contract                                                              | Owner                                  | Who uses it                                                                          |
| --------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| `readLockNeeds`, `runWithTapKey`, `readLock`                          | secrets                                | [the web server](web-server.md), as its `locks` option                               |
| `readAskedAction`, `checkAttempt`                                     | the kernel                             | secrets                                                                              |
| `handlePasskeyAdded`, `handlePasskeyEnd`, `readPasskeyNeeds`          | secrets                                | [devices](devices-and-taps.md), joined by the distribution                           |
| the salt in a passkey's options                                       | secrets gives it, devices passes it on | the browser                                                                          |
| `tapLevels` of the three operations, and of all that opens or unlocks | the distribution's rules               | secrets decides nothing about consent                                                |
| a `payment-frame` destination                                         | the wallet names it, secrets reads it  | [rules](rules.md): a deny or an ask catches it, and an allow doesn't need to name it |
| `FillPage`                                                            | secrets                                | the feature that drives the browser                                                  |

## Designer's calls and assumptions

- **Secrets owns the lock, and no feature does.** Passwords, cards and any later secret share one
  passkey set-up. Turned down: keys in the vault, where a second feature could lock nothing.
- **A tap sends the key of one lock.** Turned down: sending the private half, which would open every
  locked secret at once.
- **A tab takes no click while a card field is filled.** A click could press "Pay" outside the total
  you approved. The check on where the card goes wouldn't stop it, because the card would go to the
  right shop.
- **A tap's key lasts 2 minutes.** Without that limit, a payment held by a pause could go out long
  after your tap.
- **The fill reads the shop from the approved action.** Turned down: a site argument, because one
  wrong line in a feature would type your card anywhere.
- **Assumes a passkey can give the browser a key** (the WebAuthn PRF extension). The builder tries
  it on each browser that nixie supports. Where it is missing, the page says that this passkey can't
  open locked secrets, and offers another.
- **Assumes a browser reports the origin and the depth of the frame that holds a control.** If a
  driver can't, a card fill in a frame is refused.

## Accepted risks

- **A fill asks which secrets its action opens again, after your tap.** When a feature's own record
  changed in between, the fill can open another secret under the same lock. It still goes only to
  its own site, or to the shop you approved.
- **A card's expiry date isn't scrubbed,** because it reads like any other date. It pays for nothing
  without the number and the code.
- **A locked value isn't scrubbed from text while its lock is closed.** nixie can't know it. You see
  it only if a site echoes it later.
- **A picture may show part of a card number once the page has emptied its card fields** and the tab
  hasn't left it. The page's text is still scrubbed.
- **A backup from before a lock still opens the secret** until that backup is pruned. The page says
  so, and you change the password if it matters.
- **Losing every passkey and the recovery code loses what is locked.** The page says so at the first
  lock. You reset those passwords at their sites.
- **A feature's mistake can type the wrong one of its own unlocked cards at the shop you approved.**
  You see it on the card's statement.
- **An opened value stays in nixie's memory until its tab leaves the page or closes,** also after
  the attempt ends. The page holds the same value for as long.

## Build order

1. Page fills with `attempt`, plain values and the report, once the kernel has `checkAttempt`.
2. Card fills into a named frame.
3. The key pair, its copies and the recovery flow, once devices has passkeys and passes the salt.
4. `lock`, `unlock`, and the key of a tap.
5. A locked fill, last.

First test, before any other about locks: lock a password, end every passkey with a host code, add a
new one, type the recovery code, and open the password.

## Done when

- The first test above passes in a real browser with a virtual passkey.
- Two pages that set up a lock at once leave one key pair, and what the first locked still opens.
- A stale recovery copy and a stale passkey copy change nothing.
- A test driver on a local page types a locked password that nixie made, and a card into a named
  frame of another origin. It refuses a frame that the action didn't name, a deeper one, and one
  over http.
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

- What the vault and the wallet show, and which of their acts always ask.
- How the browser finds a control. The feature that drives it owns that.
