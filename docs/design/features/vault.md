# The vault

The vault keeps your passwords and cards. The assistant asks nixie to sign in, sign up or change a
password, and nixie types the values into the page. The assistant works with labels and usernames
and never reads a value. You lock the entries that matter most, and nixie then can't open one
without a tap of your passkey.

## The whole feature in code

```ts
// The assistant, on a page it has read. nixie types and presses the control in one step.
await assistant.act('vault.sign-in', { viewID: 'vue_3k9a', entryID: 'acc_7k2d', submit: 'E9' });
// → { status: 'signed-in' | 'next-step' | 'stayed', page: { text } }

await assistant.act('vault.sign-up', {
  viewID: 'vue_3k9a',
  submit: 'E9',
  label: 'Tide shop',
  username: 'marlow@post.example',
  passwordRules: { maxLength: 20, symbols: false }, // left out, 24 characters with symbols
});
// → { status, entryID: 'acc_9m4t', isPending: false, page }

await assistant.act('vault.change-password', { viewID, entryID, submit: 'E9' });
await assistant.act('vault.add-site', { viewID, entryID }); // always asks you

// You, on the Vault page.
await you.act('vault.add', {
  kind: 'password',
  label,
  sites: ['https://tide.example'],
  username,
  password,
});
await you.act('vault.add', { kind: 'card', label, number, expiry: '04/29', code });
await you.act('vault.lock', { entryID }); // no tap
await you.act('vault.forget', { entryID }); // a tap, which a recent one covers
```

```ts
const kit = defineFeature<VaultTables>()({
  name: 'vault',
  subjects: {
    entry: { shortIDPrefix: 'acc' },
    group: { shortIDPrefix: 'grp' },
    lock: { neverForgotten: true }, // the key pair, its copies and the key of each lock
  },
  migrations: VAULT_MIGRATIONS,
  uses: {
    passwords: secrets.use({ type: 'password', isRevealable: true }),
    cards: secrets.use({ type: 'card', isRevealable: true }), // number, expiry and code are three secrets
    files: files.use(), // the pages of failed fills
    timers: timers.use({ onDue: noteLongPending }),
  },
});

export interface VaultOptions {
  // The browser. The computer feature has each of these, and the vault never imports it.
  readonly browser: {
    readonly readView: WiredReadPort<[viewID: string], BrowserView | null>;
    readonly fill: (request: FillRequest) => Promise<FillReport>; // secrets checks it, the browser types
    readonly readLanding: (tab: BrowserTab, signal: AbortSignal) => Promise<Landing>;
    readonly savePage: (tab: BrowserTab, signal: AbortSignal) => Promise<Uint8Array>;
    readonly desktop: SubjectRef; // for uses and the lane
    readonly clearSite: (origins: readonly string[], signal: AbortSignal) => Promise<void>;
  };

  // Whether a move from one group to another lets nixie do more without asking.
  readonly isWider: WiredReadPort<[from: SubjectRef, to: SubjectRef], boolean>;

  // Which secrets another feature's operation opens, for the key that a tap brings.
  readonly opens: Readonly<Record<string, WiredReadPort<[input: unknown], readonly string[]>>>;

  readonly passkeys: PasskeyPorts; // isPasskeyLive, readAskedAction and readActionWork, as secrets takes them today
  readonly pendingNoticeAfterMs?: number; // 7 days
  readonly failedPagesKept?: number; // 50
}
```

The distribution joins it to its neighbours and holds every choice about consent:

```ts
const vault = createVault({
  browser: {
    readView: computer.readView,
    fill: (request) => secretsService.unsealing.fillPage(request, computer.fillPage),
    readLanding: computer.readLanding,
    savePage: computer.savePage,
    clearSite: computer.clearSite,
    desktop: computer.desktop,
  },
  isWider: rules.isWider,
  opens: { 'wallet.pay': (wired, input) => wallet.readRefsToOpen(wired, input) },
  passkeys,
});

// NEW, the locks' move out of secrets. Secrets knows that a value is sealed, and whom to ask.
const secretsService = secrets.create({ readSealKey: (asked) => vault.readTapKey(asked) /* … */ });

createDevices({
  readPasskeyNeeds: vault.readPasskeyNeeds, // what stops the last passkey from going
  onPasskeyAdded: [vault.handlePasskeyAdded],
  onPasskeyEnd: [vault.handlePasskeyEnd],
  // …
});

// The web server's option, which secrets fills today.
const locks = { readNeeds: vault.readLockNeeds, run: vault.runWithTapKey, read: vault.readLock };
```

```ts
// Consent.
alwaysAsk: ['vault.add-site', 'vault.open-locked'],
tapLevels: {
  'vault.open-locked': 'fresh', // a sign-in or a password change with a locked entry
  'vault.unlock': 'fresh',
  'vault.end-locked': 'fresh', // you forget a locked entry, or replace its password
  'vault.set-up-lock': 'fresh', // once, at the first lock
  'vault.add-lock-copy': 'fresh',
  'vault.replace-recovery-copy': 'fresh',
  'secrets.reveal': 'fresh',
  'vault.forget': 'recent',
  'vault.replace-password': 'recent',
  'vault.widen-group': 'recent',
},

// Starter rules.
{ name: 'allow-account-sign-in', ruling: 'allow', effects: ['vault.sign-in', 'vault.change-password'] },
{ name: 'allow-sign-up', ruling: 'allow', effects: ['vault.sign-up'], impact: { destinations: [{ kind: 'host', in: ['@known', '@owner'] }] } },
{ name: 'ask-changing-your-passwords', ruling: 'ask', effects: ['vault.change-yours'] },
```

| Operation                                                                                                  | Who may call it                 |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `vault.list`, `vault.inspect`, `vault.sign-in`, `vault.sign-up`, `vault.change-password`, `vault.add-site` | you, the conversation and tasks |
| `vault.read-entries`, `vault.add`, `vault.edit`, `vault.forget`, `vault.lock`, `vault.unlock`              | you alone                       |
| `vault.set-up-lock`, `vault.add-lock-copy`, `vault.replace-recovery-copy`                                  | you alone                       |
| `vault.add-group`, `vault.remove-group`, `vault.set-default-group`                                         | you alone                       |
| `secrets.reveal`, which stays with secrets because it shows unlocked values too                            | you alone                       |

## What changes from v1, and why

- **An act names a saved view of the page, not a live tab.** The rules judge an action from what
  nixie has stored, so the card, the rules and the fill all speak of the page the assistant read. A
  page that changed since is refused, as in v1.
- **The vault owns the locks, and secrets keeps only sealed values.** Secrets then works in a nixie
  with no passkeys.
- **Changing a password makes the new one before anything is typed.** nixie stores it sealed beside
  the old one for the length of the fill, because secrets makes the value and the vault never holds
  it. The entry has one password before the fill and one after.
- **A forget erases the entry at once.** Only clearing the site's cookies stays open and tries
  again. In v1 the whole forget waited for it.
- **A nixie without the vault has no locks.** v1 kept a passkey from being removed while the vault
  was switched off. Leaving the vault out now leaves nothing to guard.

Everything else stays as in v1. A builder could overlook these:

- A sign-up saves its entry before it types. When nothing reached the page, the entry goes. When
  something may have, it stays as pending until a sign-in works.
- A first sign-in with only a username field counts as `next-step`, and the same call then types the
  password on the next page.
- An entry the assistant made has no say over a rule about yours: the entry records who added it.
- A password shorter than 8 characters is saved, and stays readable in results. The entry carries a
  warning that says so. A locked one says that its length is unknown.
- Moving an entry into a group whose rules allow more takes a tap.

### What shouldn't come along

- **The locks of single passkeys, and their move to the shared lock.** They exist only in old
  stores.
- **Rows for forgotten entries.** v1's page lists "Forgotten entry" with nothing in it. Activity
  already says what you forgot.
- **Cards that stay listed but frozen while the wallet is off.** A distribution without the wallet
  offers no cards at all, so the page never shows one that nothing can use.
- **The hourly look for unfinished sign-ups.** A timer set at the sign-up wakes once, when it is
  due.
- **The default group as a setting in a file.** You pick it on the page.

## Choices only you can make

- **Does the page show groups before you have a second one?** My pick is no. With one group, the
  picker on each entry chooses nothing. The page shows "Add a group", and the pickers appear with
  the second group.

## The detail

### What the browser tells the vault

`readView` gives what the computer stored when the assistant last read the page. The
[computer](computer.md#what-other-features-get) owns the type. The vault uses these parts:

```ts
view.tab; // names the tab for a fill
view.origin; // 'https://tide.example'
view.desktop; // the subject of the desktop, for uses and the lane
view.fields; // [{ control: 'E4', role: 'username', origin, depth: 0, skipped: null }, …]
```

nixie picks the fields, never the assistant. A role is `username`, `password`, `current-password` or
`new-password`, and `skipped` says why a field takes none, such as "hidden".

### The operations of the assistant

Every fill is a send, with one `host` destination, `contacts: []`, `undoable: false` and
`uses: [entry, group, desktop]`. So a rule can name one entry or a group, and a take-over of the
computer makes the fill wait.

| Operation         | Input                                                                 | Effects                                                                  | It is refused when                                                                                          |
| ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `list`            | `groupID?`                                                            | reads                                                                    | the group doesn't exist                                                                                     |
| `inspect`         | `viewID`, `kind: 'password' or 'card'`, `savePage?`                   | reads                                                                    | the view is gone                                                                                            |
| `sign-in`         | `viewID`, `entryID`, `submit`                                         | `vault.sign-in`                                                          | `unknown-entry`, `wrong-kind`, `wrong-site`, `no-field`, `posts-elsewhere`, `page-changed`, `entry-changed` |
| `sign-up`         | `viewID`, `submit`, `label`, `username`, `passwordRules?`, `groupID?` | `vault.sign-up`                                                          | `unknown-group`, `bad-rules`, `no-field`, `posts-elsewhere`, `page-changed`                                 |
| `change-password` | `viewID`, `entryID`, `submit`, `passwordRules?`                       | `vault.change-password`, and `vault.change-yours` for an entry you added | as `sign-in`, and `bad-rules`                                                                               |
| `add-site`        | `viewID`, `entryID`                                                   | `vault.add-site`, with `widensAccess: true`                              | `unknown-entry`, `wrong-kind`, `site-known`                                                                 |

- Each of the three fills adds `vault.open-locked` when the entry is locked.
- `list` gives each password entry: its ID, label, group, sites, username, whether it is locked or
  pending, and its warning. It leaves out cards, which the wallet lists.
- `inspect` answers from the saved view: each frame, each field, the role it would take, and why it
  takes none. With `savePage` it also keeps a copy of the page, so somebody can take a stubborn form
  apart later.
- `wrong-site` names the site of the page and tells the assistant that `vault.add-site` asks you to
  add it.
- `posts-elsewhere` means that the form sends to another site than the page's own.
- `maxLength` is 8 to 64. A made password leaves out characters that look alike.
- The card of a fill shows the entry's label, its username, the site and a picture of the page with
  the control marked. Its basis is the entry's version and the view, so a changed entry withdraws an
  open card.

### One fill, from the approval to the entry

```ts
send: {
  intent: signInIntent, // the entry, its version, the view, the controls. Never a value
  lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with the browser's own acts
  retry: { kind: 'never' },
  whenUnknown: 'fail', // the assistant reads the page to see where it stands
  timeLimitMs: 60_000,
  attempt: async (intent, context) => {
    const ready = await readReadyFill(intent, context); // the entry and the view, as approved

    const report = await browser.fill({
      attempt: context, // names the action, and so the tap of a locked entry
      tab: ready.tab,
      values: [{ control: ready.usernameControl, value: ready.username }],
      fields: [{ control: ready.passwordControl, secret: kit.uses.passwords.seal(ready.ref) }],
      submit: intent.submit,
    });

    const landing = report.hasFilled ? await browser.readLanding(ready.tab, context.signal) : null;

    return toSignInResult(report, landing);
  },
  record: writeSignIn, // the first sign-in that works ends pending
},
```

| The page after the press                      | Status      | Sign-up                 | Password change             |
| --------------------------------------------- | ----------- | ----------------------- | --------------------------- |
| moved, and asks for no password               | `signed-in` | the entry is ready      | the entry takes the new one |
| moved, and asks for a password or a next step | `next-step` | the entry is ready      | the entry takes the new one |
| stayed                                        | `stayed`    | the entry stays pending | the entry keeps the old one |
| nothing was typed                             | refused     | the entry goes          | the entry keeps the old one |

- A change types the old password when the page has a field for it, and the new one in every field
  for a new password. So it also works on a page that a reset mail opens.
- A page can move on and still have refused the password, or stay and have taken it. The next
  sign-in then fails, and the assistant resets the password by mail. The result says so when the
  account's mail reaches the assistant, and otherwise says to ask you.
- `apply` makes the new password with `passwords.put`. For a locked entry it is sealed under the
  same key, which the tap brought. `record` removes whichever of the two the entry doesn't keep. A
  result of any kind leaves one.
- When you edited or forgot the entry while the fill was out, `record` leaves your edit and removes
  the made password. The assistant hears that the entry may no longer hold the right one.
- A fill that stopped keeps a scrubbed copy of the page and the list of fields, as a file that
  copies the entry. nixie keeps the newest 50.

### Your operations

| Operation                                               | Input                                                                                                     | What to know                                                                                                                                                |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read-entries`                                          | none                                                                                                      | Every entry and group for the page, cards included, and whether a backup is due after a change to a lock                                                    |
| `add`                                                   | a password with 1 to 20 https sites, a username or none, and a value of up to 1,024 characters. Or a card | The value fields are secret input. `groupID` left out means the default group. No tap                                                                       |
| `edit`                                                  | `entryID`, `groupID?`, `password?`                                                                        | A new password has the effect `replace-password`, or `end-locked` when the entry is locked. A move that widens has `widen-group`. A card takes only a group |
| `forget`                                                | `entryID`                                                                                                 | Adds `end-locked` for a locked entry                                                                                                                        |
| `lock`                                                  | `entryID`                                                                                                 | No tap. Refused with `no-lock` until `set-up-lock` has run, so the page runs that first                                                                     |
| `unlock`                                                | `entryID`                                                                                                 | Uses the key of its own tap, in `apply`                                                                                                                     |
| `set-up-lock`, `add-lock-copy`, `replace-recovery-copy` | as in [locked secrets](../core/locked-secrets.md)                                                         | Your browser makes the keys. nixie gets the public half and encrypted copies                                                                                |
| `add-group`, `remove-group`, `set-default-group`        | a name of 1 to 32 lowercase letters, digits and hyphens, or a `groupID`                                   | A group that holds entries, or is the default, isn't removed                                                                                                |

A label is up to 200 characters, and a username up to 320. A label, a username, the sites and a
card's values never change after the add, as in v1. You forget the entry and add it again.

### Locks

The [locked secrets](../core/locked-secrets.md) design holds the keys, the copies, the recovery code
and what a tap opens. All of that belongs to the vault, and secrets keeps this much:

```ts
// NEW, the secrets module's, owned by the move of the locks.
await kit.uses.passwords.closeWith(tx, [ref], key); // seals the value under key, and forgets what nixie could open
await kit.uses.passwords.reopenWith(tx, [ref], key);
await kit.uses.passwords.put(tx, { /* … */ closeWith: key }); // a changed password of a locked entry

interface SecretsOptions {
  // Asked before a fill or a reveal opens a sealed value. null opens nothing, and asks for a tap.
  readonly readSealKey?: (asked: { ref: string; actionID: ActionID }) => Uint8Array | null;
}
```

- A lock covers one entry. For a card that is its three values, so one tap opens all three.
- The key that a tap opens lasts 2 minutes, in memory, for one action and one fill. It goes on a
  pause, a stop, a denial and a restart, and a resume doesn't bring it back.
- `opens` names the secrets of each operation outside the vault that opens a locked one. The vault
  knows its own.
- A backup from before a lock still holds the value that nixie could open. The page says so until
  the next backup is made.

### A forget

```ts
apply: async (tx, { entryID }) => {
  const entry = await readEntry(tx, entryID);

  await kit.uses.passwords.remove(tx, entry.refs);
  await tx.withdrawQuestions(entry.subject);
  await tx.forget(entry.subject); // its words, its failed pages, the results that opened it

  return tx.send({ origins: entry.origins }); // for a card, nothing is sent
},
send: {
  lane: () => ({ name: browser.desktop, atOnce: 1 }), // after a fill in progress
  retry: { kind: 'repeatable' },
  tries: () => Number.POSITIVE_INFINITY,
  timeLimitMs: 30_000,
  attempt: (intent, context) => browser.clearSite(intent.origins, context.signal),
},
```

- Clearing signs the assistant out of the site. It goes ahead when another entry has the same site,
  and the assistant signs in again with that one.
- A card has no site, so its forget sends nothing.
- The clear tries again for as long as it fails, such as while the computer moves or the sandbox
  host is silent. Until then your activity shows it as open.

### Events and tables

| Event                                                           | Clear                                              | Sealed                        |
| --------------------------------------------------------------- | -------------------------------------------------- | ----------------------------- |
| `vault.entry-added`, on the entry                               | the kind, the group, who added it, whether pending | the label, username and sites |
| `vault.entry-changed`, on the entry                             | the group, whether pending                         | the sites                     |
| `vault.entry-overdue`, on the entry                             | nothing                                            | nothing                       |
| `vault.group-added`, `vault.group-removed`, `vault.default-set` | the group                                          | the name                      |
| `vault.lock-set-up` and the other lock events                   | as secrets has them today, under the vault's name  | the keys and copies           |

The tables are `vault_entries`, `vault_entry_sites`, `vault_groups`, `vault_failed_fills`,
`vault_lock` and `vault_lock_copies`. An entry's row holds its secret refs, its version and the ID
of its lock. No table and no event holds a value.

### What you see

- **Entries** show the label, group, sites and username, with a mark for a card, a locked entry and
  a pending one. Each row has Reveal, Lock or Unlock, Forget, a group picker and New password.
  Forget asks you to confirm.
- **Reveal** shows the value until you hide it or leave the page. The page keeps no copy.
- **Add an entry** and **Add a card** are two forms. The card form asks for a label, the number, the
  expiry and the code, and says to set a spending limit at your bank.
- **The first lock** taps once, makes the key pair in your browser, and shows one recovery code for
  the whole vault, once. The page shows it only after it has read the stored copy back.
- **Passkeys that open nothing** are listed under Locks, each with "Let this passkey open locked
  entries".
- **An unfinished sign-up** is told once, after 7 days, with the items that wait for you. The vault
  exports `waiting` for the notifications feature, which wakes on `vault.entry-overdue`.
- The page watches `vault.` events, and lists `vault.add`, `vault.edit` and `secrets.reveal` among
  the operations whose values it erases from memory.

### When something arrives in the middle

| Arrives                     | A fill                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| a forget of its entry       | One that is out ends first, because the clear waits in the same lane. A queued one is refused with `unknown-entry`            |
| a pause                     | One that is out ends. A queued one waits, and a locked one asks for your passkey again after the resume                       |
| a crash after the first key | It ends as failed, and says that the site may have taken it. A sign-up stays pending, and a password change keeps the old one |
| a restart while it waits    | The computer slept, which closed the page. The fill is refused with `page-changed`, and the assistant opens the page again    |
| a silent browser            | The time limit ends it, as a crash after the first key does                                                                   |
| the same request twice      | The second waits its turn, and finds that the page changed                                                                    |

### What the wallet gets

```ts
interface Card {
  readonly entry: SubjectRef;
  readonly group: SubjectRef;
  readonly label: string;
  readonly version: number;
  readonly isLocked: boolean;
}

vault.readCard; // WiredReadPort<[entryID], Card | null>
vault.listCards; // WiredReadPort<[], readonly Card[]>
vault.sealCard; // (card) => its three secrets, still closed. A fill opens them at the approved shop
```

## How it's built

Secrets, page fills, locks and the tap keys are built. The feature isn't. The
[computer](computer.md) comes first, up to its ports for other features.

1. Move the locks from secrets to the vault, with the events, the tables, the web server's option
   and the hooks of devices. Stop and bring the shape back if secrets needs more than the four
   additions above.
2. Entries, groups and the page, with add, edit, forget and reveal.
3. Sign-in, inspect and the page of a failed fill.
4. Sign-up, password change and add-site, with the pending timer.
5. The clear after a forget.

These v1 tests come across under their titles:

- `modules/vault/src/tool/run-sign-in.heavy.test.ts`, `run-sign-up.heavy.test.ts`,
  `run-rotate.heavy.test.ts`, `create-password.test.ts` and `is-fill-unsent.test.ts`
- `modules/vault/src/entry/fill-entry.heavy.test.ts`, `forget-entry.heavy.test.ts`,
  `reveal-entry.heavy.test.ts`, `write-entry-add.heavy.test.ts` and
  `write-entry-update.heavy.test.ts`
- `modules/vault/src/group/is-group-widening.test.ts` and
  `apps/server/src/erasure/clear-vault-site.test.ts`
- `apps/web/src/vault/vault-entries.test.tsx` and `apps/web/src/routes/vault.browser.test.ts`
- `apps/server/e2e/runtime-vault-sign-in.test.ts`, `runtime-vault-sign-up.test.ts` and
  `runtime-vault-locked-sign-in.test.ts`

Two are new. A change of a password that the page refuses leaves the old one and no other. A
distribution with no vault starts, and removes its last passkey.

`bun verify` proves it with `sign-in-to-account` and `sign-up-for-account`, then by locking an entry
on the page, signing in with it from a conversation, and answering its card with a passkey.
