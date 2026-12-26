# Secrets

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)
- **Parts of the same service:** [browser sign-ins](browser-sign-ins.md) and
  [page fills](page-fills.md)
- **Read with:** [outside access](outside-access.md), which owns where a request may go

One service keeps every password, key and sign-in, and opens each one only as it leaves for a place
it is bound to. No feature reads a saved value. The service also makes passwords, signs with a key
pair, scrubs each reply as it streams, and tries once more when a service refuses a sign-in.

## Shape

```mermaid
flowchart LR
  feature -->|"put, make"| secrets[secrets service]
  feature -->|a sealed secret| exits[request or socket]
  exits --> secrets
  secrets -->|"pass and binding match"| place[the bound place]
  place -->|reply| scrub
  scrub -->|value scrubbed| feature
```

## Behaviours

| What v1 does                                                                 | v2      | v1 test, or the reason for a change                                                                                                                    |
| ---------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sends a secret only to its bound sites, and drops it on a redirect elsewhere | kept    | `it refuses a request to an origin the caller did not pass, and sends nothing`. The network follows no redirect                                        |
| Never sends a sign-in's token to the provider's own sign-in addresses        | kept    | `it sends a sign-in's token nowhere at its own token address`                                                                                          |
| Scrubs a sent secret from replies, headers, errors and streams               | kept    | `it removes a value that the service sends split across stream chunks`, `it removes a mixed-case value from the name of a response header`             |
| Holds one stream event, up to a cap, before it passes it on                  | changed | Only a possible start of the secret is held, so an event has no cap and no wait for its end                                                            |
| Names the entry whose secret it scrubbed                                     | kept    | `it cuts the secret out of a text with a marker that names the entry`                                                                                  |
| Scrubs the deployment's own secrets from results                             | kept    | The distribution hands them over as `alsoKnown`                                                                                                        |
| Finds the public shapes of keys, in linear time                              | kept    | `it scans a 16 KB hostile URL in linear time`                                                                                                          |
| Sends a refused request again, once, after a renewal                         | kept    | `it refreshes once and retries once on a rejected request`                                                                                             |
| Makes a password within the site's rules                                     | kept    | 24 characters, or fewer when the site says so, with no look-alike characters                                                                           |
| Shows you one value after a fresh tap                                        | kept    | `#reveal checks the binding of the tap before the form of the key, and refuses text that is no entry key under a tap for another call as a failed tap` |
| Leaves the bytes of a picture alone when it scrubs a card's code             | kept    | `it shows a drawn image whose bytes hold a card code`. The sent secret is scrubbed even there                                                          |

The size limits of a reply and of a socket message are in [outside access](outside-access.md).

## Contracts

### Keeping and making a secret

```ts
uses: { passwords: secrets.use({ type: 'password', isRevealable: true }) },

const added = await tx.append({ kind: 'vault.added', subject: entry, copies: [], payload });

const { ref, isTooShortToScrub } = await kit.uses.passwords.put(tx, {
  shortID: added.shortID, // the entry's, such as 'acc_7k2d', so the mark can name the entry
  make: { maxLength: 20 }, // in place of value. nixie makes it, and you see it only by revealing it
  label: 'Tide shop',
  sites: { origins: ['https://tide.example'], methods: [], placement: { kind: 'typed' } },
});

// publicKey is the raw P-256 point in base64url, and null for any other secret. Keep it: nixie gives it once.
const { ref, publicKey } = await kit.uses.vapid.put(tx, { make: 'key-pair', label: 'web push' });
const signature = await kit.uses.vapid.sign(ref, bytes); // ES256, 64 raw bytes
```

```ts
// The secrets module.
interface PasswordLimits {
  maxLength?: number; // 8 to 64. The password has 24 characters, or this many when fewer
  symbols?: boolean; // true
}

interface PutSecret {
  // …existing fields: ref, label, sites, signIn. A key pair takes only label and shortID
  shortID?: string | null; // of the record it belongs to. Given with a new secret, and kept for good
  value?: string; // exactly one of value and make
  make?: PasswordLimits | 'key-pair';
}

interface KeptSecret {
  // …existing fields: ref, label, sites, isEnded, isTooShortToScrub. sites is null for a key pair.
  // The end of a sign-in's grant isn't here. onSignedIn gives it once
  fingerprint: string | null; // 8 hex digits, keyed, so you can tell two values apart. null when sealed
  keyID: string | null; // the key that seals the value, for the feature that holds the keys. null for any other

  // Set for a sign-in while its renewals fail: when the first of them failed, and why the last did.
  // It stays in memory, so it is null after a restart until a renewal fails.
  trouble: { sinceMs: number; reason: 'denied' | 'refused' | 'busy' | 'no-answer' } | null;
}

type Sites =
  | Binding
  | readonly Binding[] // the first that fits the request is used. When one is typed, all are, with the same placement
  | { approvedByAction: true; placement: TypedPlacement }; // always with parts

interface TypedPlacement {
  kind: 'typed';
  noun?: string; // what a mark calls the value, such as 'password'
  parts?: Record<string, { hide: 'as-text' | 'as-lone-digits' | 'never' }>;
  whileTyped?: 'hold-tab'; // the tab takes no click, scroll, picture or download while the page holds the value
}
```

A value with `parts` is one secret whose text is a JSON object, with one text under each listed
name. Its feature names the parts, and says how the scrub looks for each. Secrets doesn't know what
a part is. A [page fill](page-fills.md#one-part-to-a-field) types one part into a field, and
`secrets.reveal` shows the whole text.

### Making the service

```ts
const secretsService = secrets.create({
  alsoKnown: mountedSecrets, // a set that may grow: each secret read from a mounted file. Never stored
  keyHolder: vault.keyHolder, // left out, no secret can be sealed
  // For browser sign-ins. Left out, nixie refuses to start with a feature that signs in through your browser.
  browsers: {
    isSessionOpen: devices.isSessionOpen,
    sessionType: SESSION_SUBJECT_TYPE,
    returnURL: buildSignInReturnURL(origin), // null while nixie has no address
  },
});
```

### Bringing in what an earlier nixie kept

```ts
// For an import alone, in its own write, before the install finishes.
const { refs } = await secrets.importKept(tx, log, {
  kept: [
    { feature: 'mail', type: 'account', label: 'Home mail', sites, value }, // and signIn, when it has one
    // sealed. The vault's import gives the ID of the key, and nixie never opens the value
    {
      feature: 'vault',
      type: 'entry',
      label: 'Tide shop',
      sites,
      sealed: { keyID, value, boundTo },
    },
  ],
  actorID, // who does the import
  atMs,
  newID,
});
```

### When a secret can't go

```ts
// Nothing changed, so its changed is always 'nothing'. A secret that is removed once its request may have
// left ends the use with a plain SendRefusedError that says { changed: 'unknown' }.
class SecretRefusedError extends SendRefusedError {
  // …existing: canClear
  why: 'ended' | 'missing' | 'renewal-failed' | 'not-allowed'; // the sign-in ended, there is no value, no answer to a renewal, any other refusal
}
```

### Finding a secret in text

```ts
secretsService.scrubText('the code is s3cret-pass'); // → 'the code is [password removed: acc_7k2d]'
secretsService.scrubBytes(fileBytes); // → the bytes without any secret, or the same array when they hold none
secretsService.scanText(text, { shapes: true }); // → { rule: 'kept' } | { rule: 'github-pat' } | null
secretsService.scanText(url, { shapes: true, isAddress: true }); // the same, and its host in any letter case
secretsService.scrubPayload({ kind, clear, payload }); // → the payload without the secrets in alsoKnown

// For a feature that is given a secret beside a text it will keep, before either is stored.
isSecretInText(key, url, { isAddress: true }); // → true when the text holds it, as scanText finds one
```

### Showing a value

```ts
await act('secrets.reveal', { ref }); // → { value }, on your page alone
```

### A value that only its key opens

Secrets can keep a value sealed under a key that it never stores, and asks one feature for that key
when an action opens the value. In the standard app that feature is
[the vault](../features/vault-locks.md), and the key comes from your passkey.

```ts
// The secrets module. The distribution gives it to secrets.create, and no feature gets it.
interface KeyHolder {
  feature: string; // the one feature whose secrets may be sealed
  howToOpen: string; // 'It opens with a passkey.', for a refusal and a card
  readKey: WiredReadPort<
    [{ actionID: ActionID; keyID: string; refs: readonly string[]; reader: 'apply' | 'attempt' }],
    Uint8Array | null // the 32 bytes, or null when the action brought none
  >;
  takeKey: (actionID: ActionID, keyID: string) => boolean; // uses the key up. false when it is gone
  dropKeys: () => void; // as nixie stops
}

// For that feature alone. The start refuses any other feature that declares it.
uses: { entries: secrets.sealable.use({ type: 'entry', isRevealable: true }) },

await entries.sealUnder(tx, [ref], { keyID, key }); // forgets the value that nixie could open
await entries.unseal(tx, { keyID, key }); // opens every secret under the key again
await entries.put(tx, { ref, value }, { keyID, key }); // a new value under the key
await entries.listSealed(tx); // → { isWhole, sealed: [{ ref, keyID }] }. isWhole is false after a skipped event
await entries.readDoesOpen(tx, { keyID, key }); // → whether the key opens what it sealed
```

## Constraints

### Where a value goes

- For a request or a socket, secrets checks the pass and then the binding for that exact place. For
  a page, it checks the attempt and then the site. Only after that does it read the value.
- A request or a socket registers to be cut off before secrets reads its binding and its value. So a
  site or a value that changes while it opens cuts it off before it sends.
- A secret that is typed is never sent in a request, and one that is sent is never typed. A typed
  secret names each page's site in full, with no suffix.
- A secret goes over plain http only where [outside access](outside-access.md) allows it. A binding
  holds no range of its own.
- A sign-in's token never goes to a path under `/oauth2/`, nor to its provider's authorize, token or
  revoke address. Only the service calls those. A feature names the authorize address as
  `authorizeURL`, when its provider has one.
- The action that signs in lists its provider's sites in `contacts`. Secrets keeps which action
  signed in, and passes it as `coveredBy` when it renews the sign-in or ends it at the provider. A
  worker that keeps a sign-in later names the action that asked for it, as `signedInBy` of `put`.
  When secrets has no action, as for a sign-in kept by an older release, only a rule can allow those
  two requests.
- A provider is at a public address, at a local origin, or in the private range that the sign-in
  names as `within`.
- A change to a secret's sites needs an action that widens access. Removing a site doesn't, and it
  cuts off requests and sockets that use the secret there. Those to a site that stays go on.
- A new value, or a new provider for the sign-in, cuts off requests that still carry the old one,
  and a renewal under way.
- A key pair is only signed with. It has no sites, and its private half never leaves nixie. `sign`
  reads the key in one transaction, so it signs or refuses with `missing`.
- A feature can seal, sign with and remove only its own secrets.
- Removing a secret forgets its name at once, in the action that brought it in and in each result
  that listed it. The value stays only for its last use, such as telling a provider that a sign-in
  is over.
- Secrets never removes a made value by itself. The feature that asked for the value removes it. For
  example, the vault removes the old password once the site's page has moved on.
- `remove(tx, ref, { old: 'dropped' })` is for a value that nixie made and nothing came to use, such
  as a new password that a site refused. It erases the value in the same commit and counts as no
  forget, so the action that made the value keeps its result, and you still learn how it ended.
  Secrets refuses it for a sign-in, whose provider must first hear that it is over.

### Bringing in

- `importKept` refuses a store whose install has finished. It keeps every entry in one commit, or
  none.
- `importKept` keeps a sealed secret sealed, and never opens it. `boundTo` is the ID that the
  earlier nixie bound the value to.
  [The vault's import](../features/vault-locks.md#bringing-in-a-lock) brings the locks in first, in
  the same write, and gives each `keyID`.

### A sealed value

- Secrets keeps the ID of a key, and never its bytes. It seals the value with the secret's own ref,
  so a value moved to another secret can't be opened.
- Only a secret that is typed into a page can be sealed, and never one that a sign-in renews.
- Secrets asks for a key only to show one value to you or to type it into a page. It uses the key up
  as it types the value.
- The scrub covers a sealed value only while it is open.
- With no key holder, or with one that has no key for the action, secrets refuses to open the value
  and changes nothing.

### What comes back

- A reply streams as it arrives, whatever its content type. The scrub holds back only an end that
  could begin a form of the secret, and passes it on once the next bytes rule that out.
- The forms are the value as it is, percent-encoded, in base64 at each alignment, and escaped for
  JSON and HTML, in any letter case where the encoding allows it. A value with a letter outside
  ASCII is also found as a header gives it, with each of its bytes as one character.
- When a reply ends partway through a form, the scrub passes on the bytes it held back, because the
  service cut the value short.
- A request's own secret is scrubbed from its reply at any length. In other text, a value under 8
  characters isn't looked for, and `put` says so at once.
- Of a value with parts, the scrub looks for the whole text, and for each part as `hide` says. It
  looks for an `as-text` part as for any other value, and never for a `never` part. When the value
  isn't exactly its listed parts, a fill refuses it, but the scrub still looks for each text in it.
  It treats a text that no part names as `as-text`. When nixie has lost the value's sites, it treats
  every text in the value as `as-text`.
- Sealing a value makes the scrub forget the whole and each part, unless another secret that nixie
  can open holds the same text.
- While a page shows a typed part, the scrub looks for that part at any length, unless it is
  `never`.
- The scrub looks for an `as-lone-digits` part, such as a card's code, at any length. It scrubs that
  part only where no digit stands beside it, and never inside a whole random ID, because an
  operation given a cut ID finds nothing. A UUID, 12 to 64 hex digits in one case, and a nixie short
  ID with a letter after its prefix count as a random ID when no letter or digit stands beside them.
  An escape beside them counts as the character it stands for.
  - `CVV472`, `cvv-472` and `472USD` are scrubbed, and so is `cvc_4821`, which could be a label and
    its code. About 1 short ID in 1.7 million is cut that way.
  - A code that sits inside one of those shapes is left, as in `cvc_472x`.
  - A service's ID in mixed letters can still be cut, because it looks the same as words run
    together.
- A value or an `as-text` part of 12 to 19 digits, such as a card's number, is also found with marks
  between its digits, and as a JSON number.
- When a whole number of 8 digits or more in a result holds a secret, the number becomes the mark as
  text, even where the operation's output is typed as a number. A shorter number or a fraction is
  left alone, because a card's code would match an ordinary count.
- The kernel passes the payload of every event through `scrubPayload` before the log keeps it,
  whichever feature appends it. That cuts only the secrets in `alsoKnown`. A value that nixie keeps
  for a feature stays, because a weak one can read like a word the feature stored.
- An event of the secrets service that seals a secret, or may, keeps its payload whole. The clear
  part, the subject and the references of an event are never scrubbed, so a feature must put no
  secret in them.
- nixie scrubs a request's own secret from the reply at any length, also inside a picture. It looks
  for no other value in a picture, because a cut would break the picture. A picture is PNG, JPEG,
  WebP or GIF by its type and by its first bytes.
- The mark names what was hidden and its short ID, when its feature gave one. Any other reads
  `[secret removed]`. The words are the `noun` that a typed value's sites give, or else the type of
  its use. The mark of a part adds the part's name, as in `[card number removed: acc_7k2d]`.
- What a sandbox sends out is also scanned for the public shapes of keys. Page traffic is scanned
  for kept values only.
- A host name leaves in lower case, with wide letters made plain and letters outside ASCII encoded.
  So in the host of an address, nixie looks for a kept value in any letter case and in that
  encoding.
- The shapes are a fixed list, with a check for text that only looks like a key. `re2js` runs each
  in linear time, behind `scanText`, so the engine can change.
- A match names its rule and never the text.

### A refused request

- On a `401` to a request that carried a renewed token, secrets renews once, whatever the token's
  age, and sends the same request with the same body again.
- When another request has already renewed the token, secrets sends the refused request again with
  the new token.
- A second `401` goes to the caller, and doesn't end the sign-in.
- A pasted key is never tried twice.

### Showing a value

- `secrets.reveal` is yours alone, takes a fresh tap for that ref, and works only for a use with
  `isRevealable`. It refuses a key pair, and a secret that is gone. A use can also give
  `readRevealRefusal`, which says why you can't see a secret now. The operation checks before it
  asks for a tap and again before it opens the value. A separate request for a passkey challenge can
  still start a tap, which grants no access to a withheld value.
- The answer is never kept. When it was lost, press again, with a new tap.

### What arrives in the middle

| Arrives                | A request with a secret                                                          | A reveal                       |
| ---------------------- | -------------------------------------------------------------------------------- | ------------------------------ |
| a forget               | of the secret: the request goes on                                               | of the secret: refused as gone |
| a pause                | The kernel stops new attempts. One under way ends                                | is your own action, so it runs |
| a crash or restart     | The send's own rules hold                                                        | The value is lost. Press again |
| a restore              | A key you disconnected since the copy may be back, until you disconnect it again | nothing to restore             |
| a silent service       | The request's own limit ends it                                                  | reaches nothing                |
| the same request twice | The kernel's keys decide                                                         | says that nixie has no copy    |
| an older store         | A single binding reads as a list of one, and a missing field as its usual value  | the same                       |
| a rule that now denies | The pass refuses it                                                              | is your own action, so it runs |

## Contracts shared with other pieces

| Contract                                         | Owner                                   | Who uses it                                                                       |
| ------------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------- |
| `SealedSecret`, as a type                        | the kernel. Secrets makes and opens one | every request, socket and fill                                                    |
| `withSecrets(network, secretsService.unsealing)` | secrets                                 | the distribution, once                                                            |
| `alsoKnown`                                      | secrets                                 | the distribution hands over the sandbox host's token, the root key and their like |
| `SecretRefusedError.why`                         | secrets                                 | [model providers](model-providers.md), to say why work waits                      |
| `scrubPayload`                                   | secrets                                 | the kernel, on each event it appends                                              |
| `scrubText` and `scanText`                       | secrets                                 | the kernel, the agent and the sandboxes                                           |
| `scrubBytes`                                     | secrets                                 | [files](files.md), on each file a feature stages, except a picture                |
| size limits, plain http, the pass                | [outside access](outside-access.md)     | every request with a secret                                                       |
| `secrets.reveal` takes a fresh tap               | the distribution's `tapLevels`          | the rules                                                                         |

## Designer's calls and assumptions

- **The scrub holds back only a possible start of the secret.** Turned down: holding a whole event.
  One provider names no content type, and long answers pass any cap.
- **Every reveal takes a fresh tap,** of an unlocked secret too, because a value on screen can't be
  taken back.
- **Assumes that holding back a possible start keeps streams fast and leaks nothing.** A test tries
  every form split at every byte, against a reply that ends mid-form.

## Accepted risks

- **A short password can show up in a result.** The entry carries a warning.
- **A provider that echoes a secret in a form nobody lists gets past the scrub.** You would see it
  in the activity, and change the secret.
- **A page that is given a password or a card can pass it on** in a form nixie can't recognise.
- **A restore can bring back a key that you disconnected after the last backup.** Disconnect it
  again after the restore, because no page lists the keys that came back.

## Builder decides

- How a value is sealed, and how the fingerprint is keyed.
- The order of the forms in the scrub, and how a stream is searched.
- The table layout, the wording of each refusal, and the names of internal functions, files and
  tests.

## Out of scope

- What locks a value, and what opens it. [The vault](../features/vault-locks.md) owns that.
- What an entry, a group or a card looks like, and which acts ask. The vault, the wallet and the
  rules own those.
- Signing in to a model provider with a code. [Model providers](model-providers.md) own it.
- A secret in an input that waits on a card. Only you run such an operation, from a page.
