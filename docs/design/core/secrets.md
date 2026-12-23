# Secrets

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Read with:** [outside access](outside-access.md), which owns where a request may go, and
  [devices and taps](devices-and-taps.md), which owns the passkeys

One service keeps every password, key and sign-in, and opens each one only as it leaves for a place
it is bound to. No feature reads a saved value. This design adds what the service lacks: signing in
through your browser, passwords that nixie makes, signatures, and secrets that nixie can't open
without your passkey. It also lets a reply with no content type stream, and lets a card go to the
shop you approved.

## Shape

```mermaid
flowchart LR
  feature -->|"put, make, begin, lock"| secrets[secrets service]
  feature -->|a sealed secret| exits["request, socket, page fill"]
  exits --> secrets
  secrets -->|"pass and binding match"| opened[the value]
  tap[your passkey] -->|key of one lock| secrets
  opened --> place[the bound place]
  place -->|reply| scrub
  scrub -->|value cut out| feature
  secrets -->|"secrets.renew, secrets.revoke"| provider[sign-in provider]
```

## Behaviours

| What v1 does                                                                     | v2          | v1 test to carry across, or the reason for a change                                                                                                    |
| -------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sends a secret only to its bound sites, and drops it on a redirect elsewhere     | kept, built | `it refuses a request to an origin the caller did not pass, and sends nothing`. The network follows no redirect                                        |
| Cuts a sent secret from replies, headers, errors and streams                     | kept        | `it removes a value that the service sends split across stream chunks`, `it removes a mixed-case value from the name of a response header`             |
| Holds one stream event, up to a cap, before it passes it on                      | changed     | Nothing is held but a possible start of the secret, so there is no cap for one event and no wait for its end                                           |
| Renews a sign-in 5 minutes before its token ends, and every 7 days               | kept, built | `it refreshes before the token expires, and not before`, `it refreshes a token at least every 7 days`                                                  |
| Renews once for requests that arrive together, and tries a refused request again | kept, built | `it runs one refresh per credential at a time`, `it refreshes once and retries once on a rejected request`                                             |
| Marks a sign-in failing after 3 renewals that fail, and working once one works   | kept        | `it marks the credential failing after 3 failed refreshes in a row`, `it returns a failing credential to active when a refresh succeeds`               |
| Tells the provider when a sign-in is removed                                     | kept, built | `it answers refused with the provider error when the revoke endpoint answers 400`                                                                      |
| Signs in to Google with a secret client, and to a tool server with none          | kept        | One shape does both. `it sends the code, the verifier of the consent URL, the secret and the registered redirect URI`                                  |
| Finishes a sign-in once, for the session that started it, within 10 minutes      | kept        | `it refuses a state that another device session started, and lets the right one finish`, `it works once for a state`                                   |
| Checks who issued the return, and reads the account from the ID token            | kept        | `it checks the issuer of an ID token before it reads the claims`                                                                                       |
| Refuses another account when you sign in again to one                            | kept        | `it answers ACCOUNT_MISMATCH for a consent again with another account, and keeps its token out`                                                        |
| Keeps nothing, and revokes, when the provider gives no lasting token             | kept        | `it keeps nothing and revokes the access token for a token response with no refresh token`                                                             |
| Never revokes a grant that another live connection to the account still uses     | kept        | `it never revokes the grant of an account that another live connection reaches`                                                                        |
| Keeps a tool server's sign-in in memory, so a restart ends it                    | changed     | It is kept sealed, as Google's is, so the page can still finish                                                                                        |
| Makes a password within the site's rules                                         | kept        | 24 characters, or fewer when the site says so, with no look-alike characters                                                                           |
| Locks an entry so that only your passkey opens it                                | kept        | `it leaves no key store row that opens the secret without the entry key`                                                                               |
| Refuses to end the last passkey that opens a locked entry                        | kept        | Through a hold in devices, so it stands in a distribution that has no vault                                                                            |
| Holds the key of a tap for one action, for 2 minutes, in memory                  | kept        | `it gives the key back to the action it was held for and to no other`, `it finds no key once the tap lifetime has passed`                              |
| Shows you one value after a fresh tap                                            | kept        | `#reveal checks the binding of the tap before the form of the key, and refuses text that is no entry key under a tap for another call as a failed tap` |
| Makes a backup due when a lock changes                                           | kept        | `it writes the record that makes a backup due, with the cause lock`                                                                                    |
| Types a card into the frames of the shop you approved                            | kept        | The card names no site of its own                                                                                                                      |
| Leaves the bytes of a picture alone when it cuts a card's code                   | kept        | `it shows a drawn image whose bytes hold a card code`. A file stored as it came is still cut                                                           |

## Contracts

### Keeping and making a secret

```ts
uses: { passwords: secrets.use({ type: 'password', isRevealable: true }) },

const { ref, isTooShortToScrub } = await kit.uses.passwords.put(tx, {
  make: { maxLength: 20 }, // in place of value. nixie makes it, and you see it only by revealing it
  label: 'Tide shop',
  sites: { origins: ['https://tide.example'], methods: [], placement: { kind: 'typed' } },
});

const { ref, publicKey } = await kit.uses.vapid.put(tx, { make: 'key-pair', label: 'web push' });
const signature = await kit.uses.vapid.sign(ref, bytes); // ES256, 64 raw bytes. A key pair is only signed with
```

```ts
// The secrets module.
interface PasswordRules {
  maxLength?: number; // 8 to 64. The password has 24 characters, or this many when fewer
  symbols?: boolean; // true
}

interface Put {
  // …existing fields: ref, label, sites, signIn
  value?: string; // exactly one of value and make
  make?: PasswordRules | 'key-pair';
  lockWith?: string; // a ref. When that secret is locked, this one takes the same lock
}

interface KeptSecret {
  // …existing fields: ref, label, sites, isEnded, isTooShortToScrub
  fingerprint: string; // 8 hex digits, keyed, so you can tell two values apart
  lockID: string | null;
  trouble: { sinceMs: number; reason: 'refused' | 'busy' | 'no-answer' } | null; // of a sign-in
  endsAtMs: number | null; // the end of the grant, when the provider names one
}

interface Binding {
  // …existing fields. An origin may start with http:// only beside a within
  within?: string; // '192.168.1.0/24'
}

// For a card. It may be typed where the approved action goes, and nowhere else.
type Sites = readonly Binding[] | Binding | 'approved-by-action';
```

### Signing in through your browser

```ts
uses: { accounts: secrets.signIns.use({ type: 'account', onSignedIn, onFailed, onChanged }) },

// In the apply of the action that asks. Its contacts name the token site.
const started = await kit.uses.accounts.begin(tx, {
  provider: { authorizeURL, tokenURL, revokeURL, issuer: 'https://accounts.example' },
  client: { id: clientID, secret: kit.uses.clients.seal(clientRef) }, // secret left out for a public client
  scopes: ['openid', 'email', 'mail.read'],
  params: { access_type: 'offline', prompt: 'consent' },
  sites: { origins: ['https://mail.example'], methods: ['GET'], placement: { kind: 'header', header: 'authorization', scheme: 'bearer' } },
  returnTo: '/settings/connections',
  replaces: oldRef, // the sign-in to renew. Left out for a new one
});
// → { signIn: 's7', authorizeURL: 'https://accounts.example/auth?…', expiresAtMs }
```

```ts
// The secrets module.
interface SignInOptions<S extends Scope> {
  type: string;

  // The token is saved in the same commit. A throw keeps nothing and tells the provider so.
  onSignedIn: (
    tx: ApplyTx<S>,
    signedIn: {
      signIn: string;
      ref: string;
      account: { subject: string; email: string | null } | null; // null when there is no ID token
      scopes: readonly string[]; // what you granted, which may be fewer than asked
      endsAtMs: number | null;
    },
  ) => Promise<void>;

  onFailed: (tx: ApplyTx<S>, failed: { signIn: string; reason: SignInFailure }) => Promise<void>;

  // failing: the provider doesn't answer or is busy. ended: it takes the sign-in no more.
  onChanged: (
    tx: ApplyTx<S>,
    changed: { ref: string; now: 'working' | 'failing' | 'ended' },
  ) => Promise<void>;
}

type SignInFailure =
  | 'refused-by-you'
  | 'expired'
  | 'wrong-issuer'
  | 'other-account'
  | 'nothing-lasting'
  | 'provider-refused'
  | 'provider-unreachable';

interface Begin {
  // …the fields above
  resource?: string; // RFC 8707, for a tool server
}

// The web server calls this for the return page. The session must be the one that asked.
finishSignIn({ sessionID, state, code, error, issuer });
// → { kind: 'finished', to: '/settings/connections' } or { kind: 'refused', reason: 'other-account' }
```

### Locking

```ts
await kit.uses.cards.lock(tx, [numberRef, expiryRef, codeRef]); // → { lockID }. One tap then opens all three
await kit.uses.cards.unlock(tx, numberRef); // unlocks the three. Needs the key of this action's tap

await act('secrets.read-lock', {}); // → { publicKey, hasRecoveryCopy, passkeys: ['p1'], locked: 2 } or null
await act('secrets.set-up-lock', { publicKey, copy, recoveryCopy });
await act('secrets.add-lock-copy', { passkeyID, copy });
await act('secrets.replace-recovery-copy', { recoveryCopy });
await act('secrets.reveal', { ref }); // → { value }, on your page alone
```

Your browser makes one key pair for all of nixie, RSA of 3072 bits. It encrypts the private half for
your passkey, and once more for a recovery code that it shows you once. nixie keeps those copies and
the public half. Locking makes a new key for those secrets, seals the values under it, seals that
key to the public half, and forgets the values nixie could open.

When a tap must open a locked secret, the browser opens the private half with the passkey, uses it
to open the key of that one lock, and sends that key beside the tap.

```ts
// For the web server. It never puts a key in an input, a log or a reply.
const needs = await secrets.readLockNeeds([ref]);
// → { lockID, salt, copies: [{ passkeyID, copy }], recoveryCopy, sealedKey } or null when nothing is locked

await secrets.runWithTapKey({ lockID, key }, { actionID }, async () => {
  const result = await you.act('kernel.answer', answer, { presence });
  return result.kind === 'done'; // false drops the key
});
await secrets.runWithTapKey({ lockID, key }, 'this-call', run); // unlock, reveal and a changed password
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
// The secrets module. The feature that drives the browser gives FillPage, and gets the values.
type FillReport<Page> =
  | { kind: 'filled'; hasFilled: true; page: Page }
  | {
      kind: 'stopped';
      hasFilled: boolean; // true from the first key typed, so what follows may have happened
      at: { kind: 'site' | 'control' | 'expect' | 'submit' | 'changed'; control?: string };
      page: Page | null;
    };

// The browser reports, for each field, the tab's top origin and the origin of the frame that holds it.
type FillPage<Page> = (request: OpenedFill) => Promise<FillReport<Page>>; // Page is plain data
```

### Finding a secret in text

```ts
secrets.scrubText('the code is s3cret-pass'); // → 'the code is [secret removed]'
secrets.scanText(address, { shapes: true }); // → { rule: 'kept' } | { rule: 'github-token' } | null
```

### What is stored

```ts
// Added to the service's events. Each new field is optional to its reader.
type NewSecretEvents = {
  'secrets.locked': { lockID: string }; // sealed: the locked values and the sealed key
  'secrets.unlocked': { lockID: string };
  'secrets.lock-set-up': { publicKeyDigest: string }; // sealed: the public key and the recovery copy
  'secrets.lock-copy-added': { passkeyID: string }; // sealed: the copy
  'secrets.sign-in-asked': { expiresAtMs: number; sessionID: string }; // sealed: verifier, provider, client, returnTo
  'secrets.sign-in-ended': { outcome: 'signed-in' | SignInFailure };
  'secrets.trouble-changed': { now: 'working' | 'failing' | 'ended' };
};
```

## Two cases against the contract

**Paying with a locked card.** The assistant asks to pay €41.20 at a shop. The card shows the shop
and the total, and your approval takes a fresh tap. The browser opens the key of the card's lock and
sends it with the answer. The attempt then calls the fill with its own context. Secrets reads from
it that the action goes to `shop.example`, and the browser reports a tab there with a frame of the
payment company that holds the chosen number field. The three values are opened once, typed, and the
key is gone. nixie restarts before the attempt: the key was only in memory, so the fill types
nothing, and the card asks for your passkey again.

**Changing the password of a locked entry.** The action's tap gives the entry's key. In `apply`,
`put({ make, lockWith: oldRef })` makes the new password and seals it under the same key. The
attempt types the old and the new in one fill, with one opening. When the page moves on, the feature
keeps the new ref and removes the old one. When it doesn't, it removes the new one. When the fill
stopped with `hasFilled: true` and no clear answer, it keeps both and says so.

## Constraints

### Where a value goes

- Secrets checks the pass, then the binding for that exact place, and only then reads the value.
- A secret that is typed is never sent in a request, and one that is sent is never typed.
- A binding with an `http://` origin needs `within`, and the pass must name the same range.
- A change to a secret's sites needs an action that widens access. Removing a site doesn't.
- A key pair is only signed with. It has no sites, and its private half leaves nixie never.
- A feature can seal, lock, sign with and remove only its own secrets.
- A new value cuts off requests that still carry the old one.

### What comes back

- A reply streams as it arrives, whatever its content type. The scrub holds back only an end that
  could begin a form of the secret, and passes it on once the next bytes rule that out.
- The forms are the value as it is, percent-encoded, in base64 at each alignment, and escaped for
  JSON and HTML, in any letter case where the encoding allows it.
- A request's own secret is cut from its reply at any length. In other text, a value under 8
  characters isn't looked for, and `put` says so at once.
- A card's code is cut only where no digit stands beside it. A card's number is also found with
  marks between its digits, and as a JSON number.
- A reply passes whole when its type is PNG, JPEG, WebP or GIF and its first bytes agree. So do the
  bytes of a picture that nixie encoded itself. The bytes of any other file are cut before anybody
  reads them.
- Page traffic is scanned for kept values only. What the assistant opens or types, and what a
  terminal sends, is also scanned for the public shapes of keys.
- A match names its rule and never the text.

### Browser sign-ins

- `begin` needs an action that you ran in a browser session, and that session finishes it.
- The state is 32 random bytes, kept as a digest. The verifier is kept sealed. PKCE is always S256.
- The state is marked used just before the code is sent. When nothing could be sent, it stays, and
  the page can try again within the 10 minutes.
- A sign-in lasts 10 minutes. After that `onFailed` runs with `expired`.
- When the provider's `issuer` is set, a return that names another is refused. A provider without
  `issuer` takes a return that names none.
- The account comes only from an ID token that the token site itself returned, after its issuer,
  audience and end date are checked.
- With `replaces`, another account is refused, and its new token is revoked, unless a kept sign-in
  still uses that account.
- With `replaces`, the new token takes the old ref, so bindings and rules stay.
- A crash after the code went out ends the sign-in as `provider-unreachable`. A code is never sent
  twice.
- The authorize URL is secret output: the kernel keeps its digest.
- Only a `4xx` that says the grant is gone ends a sign-in. `429`, `5xx`, no answer and an unreadable
  answer make it fail and try again, after 30 seconds and up to 5 minutes.
- A renewal has 30 seconds. It drops the old token's words and is no forget, so it wakes no backup.

### Locks

- nixie never receives the private half, and refuses a public key that isn't RSA of 3072 bits or
  more.
- `lock` is refused with no key pair, or when no live passkey has a copy.
- All refs under one lock belong to one feature.
- A tap's key opens one lock, for one action, in one fill, within 2 minutes. `apply` may use it
  first.
- The key is dropped when the action isn't approved, when it ends, when its secret changes, on a
  stop, and at a restart.
- A key that doesn't open its lock refuses the call, and changes nothing.
- A fill of a locked secret with no key throws `NeedsUserError` before it types, and the question
  takes a fresh tap.
- While one passkey alone opens a locked secret, secrets holds it in devices. The hold ends when
  another passkey gets a copy, or when nothing is locked.
- When a passkey ends, its copy goes in the same write. When the last copy goes, so does the key
  pair, and the next lock sets up a new one.
- `add-lock-copy` takes a copy only for a live passkey, and only for the key pair in use.
- nixie can't tell whether a locked value is too short to scrub, so the list says that its length is
  unknown.

### Page fills

- `attempt` must come from the kernel. A copy is refused.
- A password goes only into a frame whose origin is in its binding, in a tab whose top origin is
  too.
- With `approved-by-action`, the tab's top origin must be a destination of the action, and the
  action must name exactly one. A frame of another origin is allowed when it holds a chosen card
  field.
- Everything is checked before the first key, and nothing is opened when a check fails.
- From the first key on, a tab with a typed value gives no picture, and takes no click that nixie
  didn't check, until it leaves the page.

### Showing a value

- `secrets.reveal` is yours alone, takes a fresh tap for that ref, and works only for a use with
  `isRevealable`. The answer is never kept, and a repeat of the call says that nixie has no copy.

### What arrives in the middle

| Arrives                | A browser sign-in                                                       | A renewal or a removal                                                         | A locked fill                                                                 | A change to a lock                           |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | -------------------------------------------- |
| a forget               | of the asking action: the pending sign-in goes, and a return is refused | of the secret: requests are cut off, the provider is told, then the value goes | The action's words go. One under way ends first                               | One commit, so before it or after it         |
| a pause                | finishes, because you are doing it                                      | goes on, so no sign-in is lost to a long pause                                 | The attempt under way ends. A queued one loses its key after 2 minutes        | is your own action, so it runs               |
| a stop of the work     | nothing to stop                                                         | nothing to stop                                                                | A queued one is dropped with its key                                          | nothing to stop                              |
| a restore              | A pending one has passed its 10 minutes                                 | An old token may be dead. The first renewal finds out, and says `ended`        | asks for your passkey again                                                   | The copy's locks and passkeys stand together |
| a year's expiry        | nothing to expire                                                       | nothing to expire                                                              | nothing to expire                                                             | nothing to expire                            |
| a crash or restart     | goes on, unless the code had gone out                                   | A renewal runs again. A removal may tell the provider twice                    | asks for your passkey again, or ends as unknown after the first key was typed | One commit                                   |
| a silent service       | ends as `provider-unreachable` after 30 seconds                         | The sign-in is failing, and is tried again. A removal records `unknown`        | The send's own limit ends it                                                  | reaches nothing                              |
| the same request twice | The second return is refused                                            | One renewal serves all that wait                                               | The key opens once, so a second fill asks again                               | A second lock of a locked secret is refused  |
| an older store         | has none                                                                | A missing field reads as working                                               | has none                                                                      | `lockID` reads as null                       |
| a rule that now denies | The token request is refused, and the sign-in fails                     | The renewal is refused, shows in health, and is tried again                    | The kernel stops it before the attempt                                        | The rules judge it as any action             |
| a disconnected account | A sign-in that replaces it is refused at its return                     | The renewal's answer is dropped, and its token revoked                         | The seal opens nothing, so the fill stops                                     | A removed secret leaves its lock             |

## Contracts shared with other pieces

| Contract                                                                  | Owner                                                              | Who uses it                                                                                                      |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `SealedSecret`, as a type                                                 | the kernel. Secrets makes and opens one                            | every request, socket and fill                                                                                   |
| `withSecrets(network, vault.unsealing)`                                   | secrets                                                            | the distribution, once                                                                                           |
| `openNetwork` for `secrets.sign-in`, `secrets.renew` and `secrets.revoke` | the kernel                                                         | secrets, in the name of the feature that holds the secret                                                        |
| `checkAttempt(context)` → `{ actionID, destinations, signal }`            | the kernel, which doesn't have it yet                              | secrets and sandboxes. It throws for an object the kernel didn't make                                            |
| `finishSignIn` and its refusals                                           | secrets                                                            | the web server. Its return page still has to carry the issuer, and to know `other-account` and `nothing-lasting` |
| the return address                                                        | the web server's `buildSignInReturnURL`                            | the distribution builds it from its one `origin` and gives it to secrets                                         |
| `readLockNeeds`, `runWithTapKey`                                          | secrets                                                            | the web server, only for evidence that verified as a tap                                                         |
| the salt in a passkey's challenge                                         | devices, whose challenge has no field for it yet. Secrets gives it | the browser                                                                                                      |
| `passkeys.hold`, `release` and `onPasskeyEnd`                             | devices                                                            | secrets, wired by the distribution                                                                               |
| a forget wakes the next backup                                            | the kernel and backup                                              | a lock, a new value and a removal each forget the old value                                                      |
| always asking for a locked secret or a new site                           | the distribution's rules                                           | the feature names the effect, and secrets decides nothing about consent                                          |
| `FillPage`                                                                | secrets                                                            | the feature that drives the browser                                                                              |
| `scrubText` and `scanText`                                                | secrets                                                            | the kernel, the agent, the browser and page fetches                                                              |

## What other pieces asked for

| Need                                                | Answer                                                                                                    |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| One browser sign-in for Google and tool servers     | Provided as `signIns.use` and `begin`. `onEnded` becomes `onChanged`, which also says that it works again |
| A sealed client secret                              | Provided on `client.secret`                                                                               |
| A signature with a kept key, and a made key pair    | Provided as asked                                                                                         |
| A password that nixie makes                         | Provided as `put({ make })`, with `lockWith` for one that takes an old lock                               |
| A reveal that skips the feature                     | Provided as `secrets.reveal`. The use must allow it                                                       |
| Whether a text holds a secret                       | Provided as `scanText`                                                                                    |
| Locked secrets, sealed to a key pair                | Provided differently: `lock(tx, refs)` takes no key, because secrets keeps the one public key             |
| One tap, one opening                                | Provided as `runWithTapKey`, in place of `answerWithTap`                                                  |
| A fill that names its action                        | Provided differently: `attempt: context` in place of `actionID`                                           |
| A structured fill report, `expect` and plain values | Provided as asked, with `hasFilled`                                                                       |
| A card typed at the shop you approved               | Provided as `approved-by-action`                                                                          |
| A picture left whole                                | Provided for a reply that is a picture                                                                    |
| http to a machine at home                           | Provided with `within`                                                                                    |
| The end date of a grant                             | Provided as `endsAtMs`. The feature warns, because it knows what stops                                    |
| A guard on ending a passkey                         | Provided through devices, so the vault wires nothing                                                      |
| A secret in an input that waits on a card           | Refused. Only you call such an operation, from a page                                                     |

## Designer's calls and assumptions

- **Secrets owns the lock, and no feature does.** Passwords, cards and any later secret share one
  passkey set-up, and the guard stands in a distribution with no vault. Turned down: keys in the
  vault, where a second feature could lock nothing.
- **A tap sends the key of one lock.** Turned down: sending the private half, which would open every
  locked secret at once.
- **The fill reads the shop from the approved action.** Turned down: a site argument, because one
  wrong line in a feature would type your card anywhere.
- **The scrub holds back only a possible start of the secret.** Turned down: holding a whole event.
  One provider names no content type, and long answers pass any cap.
- **A pending sign-in survives a restart.** It costs one sealed row.
- **Every reveal takes a fresh tap,** of an unlocked secret too, because a value on screen can't be
  taken back.
- **Assumes a passkey can give the browser a key** (the WebAuthn PRF extension). The builder tries
  it on each browser that nixie supports. Where it is missing, the page says that this passkey can't
  open locked secrets, and offers another.
- **Assumes holding back a possible start keeps streams fast and leaks nothing.** The builder first
  tries every form split at every byte, against a reply that ends mid-form. If a form gets through,
  the scrub holds back its longest form's length instead.
- **Assumes a browser reports the origin of the frame that holds a control.** If a driver can't, a
  card fill in a frame is refused.

## Accepted risks

- **A locked value isn't cut from text while its lock is closed.** nixie can't know it. It is cut
  from the tab it was typed into, and you see it only if a site echoes it later.
- **A backup from before a lock still opens the secret** until that backup is pruned. The page says
  so, and you change the password if it matters.
- **Losing every passkey and the recovery code loses what is locked.** The page says so at the first
  lock. You reset those passwords at their sites.
- **A provider may be told twice that a sign-in ended,** after a crash. The second is refused there.
- **A sign-in is lost when nixie stops between the provider's answer and the commit.** The page says
  that it failed, and you sign in again.
- **A short password can show up in a result.** The entry carries a warning.
- **A provider that echoes a secret in a form nobody lists gets past the scrub.** You would see it
  in the activity, and change the secret.

## When it is done

A model key is the first real use, and a browser sign-in for a tool server the second. The piece is
done when both run on it, and one page types a locked password that nixie made.

## Builder decides

- How a value is sealed, and how the salt is made.
- The order of the forms in the scrub, and how a stream is searched.
- The table layout, and when an ended sign-in's row goes.
- The wording of each refusal, and the names of internal functions, files and tests.

## Out of scope

- What an entry, a group or a card looks like, and which acts ask. The vault, the wallet and the
  rules own those.
- How the browser finds a control. The feature that drives it owns that.
- Signing in to a model provider with a code. [Model providers](model-providers.md) own it.
