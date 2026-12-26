# The vault

The vault keeps your passwords and cards. The assistant asks nixie to sign in, sign up or change a
password, and nixie types the values into the page. The assistant works with labels and usernames
and gets no password from the vault. You lock the entries that matter most, and nixie then can't
open one without a tap of your passkey. If a page repeats a locked password after the fill, nixie
can't open it to remove it from what the assistant sees.

## The whole feature in code

```ts
// The assistant, on a page it has read. nixie types and presses the control in one step.
await assistant.act('vault.sign-in', { viewID: 'vue_3k9a', entryID: 'acc_7k2d', submit: 'E9' });
// → { status: 'signed-in' | 'next-step' | 'stayed', filled: ['username', 'password'],
//     page: { address, text }, message?, fields? }  the last two when the page stayed

await assistant.act('vault.sign-up', {
  viewID: 'vue_3k9a',
  submit: 'E9',
  label: 'Tide shop',
  username: 'marlow@post.example',
  passwordRules: { maxLength: 20, symbols: false }, // left out, 24 characters with symbols
});
// → { status, entryID: 'acc_9m4t', isPending: false, page }

await assistant.act('vault.change-password', { viewID, entryID, submit: 'E9' });
// → { status: 'changed' | 'stayed', … }
await assistant.act('vault.add-site', { viewID, entryID }); // always asks you

// You, on the Vault page.
await you.act('vault.add', {
  kind: 'password',
  label,
  sites: ['https://tide.example'],
  username,
  password,
  isAssistantOwned: false, // true for an account that the assistant made
});
await you.act('vault.add', { kind: 'card', label, number, expiry: '04/29', code });
await you.act('vault.lock', { entryID }); // no tap
await you.act('vault.forget', { entryID }); // a tap, which a recent one covers
```

## What changes from v1, and why

- **An act names a saved view of the page, not a live tab.** The rules judge an action from what
  nixie has stored, so the card, the rules and the fill all speak of the page the assistant read. A
  page that changed since is refused, as in v1.
- **The vault owns the locks, and secrets keeps only sealed values.** Secrets then works in a nixie
  with no passkeys. While an app leaves the vault out, nixie gives no warning when you remove the
  last passkey that opens a lock. v1 refused that. The recovery code still opens the lock.
- **Changing a password makes the new one before anything is typed,** because secrets makes the
  value and the vault never holds it. An entry still keeps one password: the old one goes once the
  site's page has moved on. When the page stays, the new one goes.
- **A forget erases the entry's words at once.** The computer then clears the site's cookies, and
  tries again until it has. In v1 the whole forget stayed open until then.
- **A task signs up unasked only on a site in its `places`.** Your one yes to
  [the task](tasks.md#your-one-yes) covers them. v1 read them from a list in the task's definition,
  named `@task`.

- **You choose the default group in the app,** with `vault.set-default-group`. v1 reads its first
  name from the config file. A new vault starts with one named `default`.

Everything else stays as in v1. A builder could overlook these:

- A sign-up saves its entry before it types. When nothing reached the page, the entry goes. When
  something may have, it stays as pending until a sign-in works.
- On a site that asks for the username first, `vault.sign-in` types it and answers `next-step`. The
  assistant calls it again on the next page for the password.
- An entry says whose account it is, so a rule about your passwords leaves the assistant's alone. A
  sign-up makes one of the assistant's. You say it yourself on an entry that you add.
- A password shorter than 8 characters is saved, and stays readable in results. The entry carries a
  warning that says so. A locked one says that its length is unknown.
- Moving an entry into a group whose rules allow more takes a tap.
- With the wallet off, your cards stay listed and take no changes until it is back on.

### What shouldn't come along

- **The locks of single passkeys, and their move to the shared lock.** They exist only in old
  stores.

## The detail

### What it declares and takes

```ts
const kit = defineFeature<VaultTables>()({
  name: 'vault',
  subjects: {
    entry: { shortIDPrefix: 'acc', forget: 'never' }, // vault.forget takes the tap, the password and the sign-in
    group: { shortIDPrefix: 'grp', forget: 'never' }, // vault.remove-group refuses one that holds entries
    lock: { shortIDPrefix: 'lck', forget: 'never' }, // the key pair, its copies and the key of each lock
    page: { shortIDPrefix: 'svp', forget: 'plain' }, // the kept page of a failed fill
  },
  migrations: VAULT_MIGRATIONS, // the locks' first, which is built
  uses: {
    // Passwords and cards. A card is one secret: { number, expiry, code } as JSON.
    entries: secrets.sealable.use({ type: 'entry', isRevealable: true }), // built
    files: files.use(), // the pages of failed fills
    timers: timers.use({ onDue: noteLongPending }),
  },
});

// LockOptions is built: what the locks read from devices and the kernel. Its `opens`
// says which secrets another feature's operation opens.
export interface VaultOptions extends LockOptions {
  readonly clock: Pick<Clock, 'now'>;

  // The browser. The computer feature has each of these, and the vault never imports it.
  readonly browser: {
    readonly viewType: string; // the subject type of a view, so its short ID works in viewID
    readonly readView: WiredReadPort<[viewID: string], BrowserView | null>;
    readonly fillPage: (request: FillRequest, view: BrowserView) => Promise<FillReport>; // secrets checks it, the browser types
    readonly readLanding: (
      view: BrowserView,
      asked: { paymentOrigins: readonly string[]; signal: AbortSignal }, // [] for a password
    ) => Promise<Landing>;
    readonly readPageCopy: (view: BrowserView, signal: AbortSignal) => Promise<Uint8Array>;
    readonly clearSite: WiredPort<[origins: readonly string[]], void>;
  };

  // Whether a move from one group to another lets nixie do more without asking.
  readonly isWider: WiredReadPort<[from: SubjectRef, to: SubjectRef], boolean>;

  // Whether an account's mail reaches the assistant. A username that is no address counts, so it does
  // when the assistant has a mailbox.
  readonly readGetsMail: WiredReadPort<[username: string | null], boolean>;

  readonly takesCards: boolean; // false while the wallet is off. Stored cards are then listed and nothing else
  readonly ownerName: string; // what the assistant calls you, for its messages
  // From the settings file, with v1's defaults
  readonly pendingNoticeAfterMs: number; // vault_pending_notice_after, 7 days
  readonly failedPagesKept: number; // vault_dumps_kept, 50
}
```

### How the app joins it

The distribution joins it to its neighbours and holds every choice about consent.

```ts
const vault = createVault({
  // …the clock and the four ports of the locks, which are wired
  browser: {
    viewType: 'computer.view',
    readView: computer.readView,
    fillPage: (request, view) =>
      secretsService.unsealing.fillPage(request, (fill) => computer.fillPage(fill, view)),
    readLanding: computer.readLanding,
    readPageCopy: computer.readPageCopy,
    clearSite: computer.clearSite,
  },
  isWider: rules.isWider,
  readGetsMail: mail.readGetsMail,
  opens: { 'wallet.pay': (wired, input) => wallet.readRefsToOpen(wired, input) },
  takesCards: true,
  ownerName: settings.ownerName,
  pendingNoticeAfterMs: settings.vaultPendingNoticeAfterMs,
  failedPagesKept: settings.vaultDumpsKept,
});
```

The key holder that secrets asks, `passkeyHooks`, which devices takes as one option, and the web
server's `tapKeys` option are wired already. [The vault's locks](vault-locks.md) shows them. The
[rules](rules.md) list everything that always asks, in every feature.

```ts
// Consent.
alwaysAsk: ['vault.add-site', 'vault.open-locked'],
tapLevels: {
  'vault.open-locked': 'every-time', // a sign-in or a password change with a locked entry
  'vault.unlock': 'every-time',
  'vault.end-locked': 'every-time', // you forget a locked entry, or replace its password
  'vault.set-up-lock': 'every-time', // once, at the first lock
  'vault.add-lock-copy': 'every-time',
  'vault.replace-recovery-copy': 'every-time',
  'secrets.reveal': 'every-time',
  'vault.forget': 'recent',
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
| `vault.read-lock`, `vault.set-up-lock`, `vault.add-lock-copy`, `vault.replace-recovery-copy`               | you alone                       |
| `vault.add-group`, `vault.remove-group`, `vault.set-default-group`                                         | you alone                       |
| `secrets.reveal`, which stays with secrets because it shows unlocked values too                            | you alone                       |

### What the browser tells the vault

`readView` gives what the computer stored when the assistant last read the page. The
[computer](computer.md#what-other-features-get) owns the type. The vault uses these parts:

```ts
view.tab; // names the tab for a fill
view.origin; // 'https://tide.example'
view.desktop; // the subject of the desktop, for uses and the lane
view.fields; // [{ control: 'E4', role: 'username', origin, depth: 0, form: 0, skipped: null }, …]
```

nixie picks the fields, never the assistant. A role is `username`, `password`, `current-password` or
`new-password`, and `skipped` says why a field takes none, such as "hidden". A fill types only into
the form that `submit` belongs to, and into frames of the page.

### The operations of the assistant

Every fill is a send, with one `host` destination, `contacts: []`, `undoable: false`, `price: 0` and
`uses: [entry, group, desktop]`. So a rule can name one entry or a group, and a take-over of the
computer makes the fill wait.

| Operation         | Input                                                                 | Effects                                                                   | It is refused when                                                                                          |
| ----------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `list`            | `groupID?`                                                            | reads                                                                     | the group doesn't exist                                                                                     |
| `inspect`         | `viewID`, `kind: 'password' or 'card'`, `savePage?`                   | reads, and changes data when it keeps a copy                              | the view is gone                                                                                            |
| `sign-in`         | `viewID`, `entryID`, `submit`                                         | `vault.sign-in`                                                           | `unknown-entry`, `wrong-kind`, `wrong-site`, `no-field`, `posts-elsewhere`, `page-changed`, `entry-changed` |
| `sign-up`         | `viewID`, `submit`, `label`, `username`, `passwordRules?`, `groupID?` | `vault.sign-up`                                                           | `unknown-group`, `bad-rules`, `no-field`, `posts-elsewhere`, `page-changed`                                 |
| `change-password` | `viewID`, `entryID`, `submit`, `passwordRules?`                       | `vault.change-password`, and `vault.change-yours` for an account of yours | as `sign-in`, and `bad-rules`                                                                               |
| `add-site`        | `viewID`, `entryID`                                                   | `vault.add-site`, with `widensAccess: true`                               | `unknown-entry`, `wrong-kind`, `site-known`                                                                 |

- Each of the three fills adds `vault.open-locked` when the entry is locked.
- `list` gives each password entry: its ID, label, group, sites, username, whether it is locked or
  pending, and its warning. It leaves out cards, which the wallet lists. It also gives the ID and
  the name of every group, an empty one too, so the assistant can sign up into it.
- `inspect` answers from the saved view: each frame, each field, the role it would take, and why it
  takes none. With `savePage` it also keeps a copy of the page, so somebody can take a stubborn form
  apart later.
- `wrong-site` names the site of the page and tells the assistant that `vault.add-site` asks you to
  add it.
- `posts-elsewhere` means that the form sends to another site than the page's own.
- `maxLength` is 8 to 64. A made password leaves out characters that look alike.
- The card of a fill shows the entry's label, its username, its group, the site and a picture of the
  page with the control marked. Its basis is the entry's version and the view, so a changed entry
  withdraws an open card.
- The button that approves a card says what it does: "Sign in", "Sign up", "Change the password" or
  "Add the site".
- The rule that "Always allow" offers on a sign-in or a password change holds for that entry, its
  group and the host of that site alone. nixie offers none for a password change that gives
  `passwordRules` or for a [card that always asks](rules.md#what-always-asks), such as a sign-in
  with a locked entry.

### One fill, from the approval to the entry

[Page fills](../core/page-fills.md) says what secrets and the browser check before and after they
type.

```ts
send: {
  intent: signInIntent, // the entry, its version, the view, the controls. Never a value
  lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with the browser's own acts
  retry: { kind: 'never' },
  whenUnknown: 'fail', // the assistant reads the page to see where it stands
  timeLimitMs: 60_000,
  waitMs: 70_000, // past the limit, so the call answers with the status or that none came
  attempt: async (intent, context) => {
    const ready = await readReadyFill(intent, context); // the entry and the view, as approved

    const report = await browser.fillPage(
      {
        attempt: context, // names the action, and so the tap of a locked entry
        tab: ready.view.tab,
        values: [{ control: ready.usernameControl, value: ready.username }],
        fields: [{ control: ready.passwordControl, secret: vault.entries.seal(ready.ref) }],
        submit: intent.submit,
      },
      ready.view,
    );

    const landing = report.hasFilled ? await browser.readLanding(ready.view, { paymentOrigins: [], signal: context.signal }) : null;

    return toSignInResult(report, landing);
  },
  record: writeSignIn, // the first sign-in that works ends pending
},
```

| The page after the press        | Status      | Sign-up                 | Password change             |
| ------------------------------- | ----------- | ----------------------- | --------------------------- |
| moved, and asks for no password | `signed-in` | the entry is ready      | the entry takes the new one |
| moved, and asks for a password  | `next-step` | the entry is ready      | the entry takes the new one |
| stayed                          | `stayed`    | the entry stays pending | the entry keeps the old one |
| nothing was typed               | refused     | the entry goes          | the entry keeps the old one |

- A change of a password answers `changed` in both cases where the page moved. A page that then asks
  for a code from your mail or phone counts as `signed-in`.
- The result gives the words of the page only while the tab stays on the site that was filled. When
  a rule denies the site that the submit led to, it also leaves out the address.
- When the page stayed, `message` says what to do next, and `fields` says what became of each field
  on the page.
- A change types the old password when the page has a field for it, and the new one in every field
  for a new password. So it also works on a page that a reset mail opens.
- A page can move on and still have refused the password, or stay and have taken it. The next
  sign-in then fails, and the assistant resets the password by mail. The result says so when the
  account's mail reaches the assistant, and otherwise says to ask you.
- `apply` makes the new password with `vault.entries.put(tx, { make, label, sites }, entry.ref)`.
  The last argument puts it under the lock of a locked entry, with the key that the tap brought, and
  leaves that key for the fill. `record` removes whichever of the two the entry doesn't keep. A
  result of any kind leaves one.
- When you edited or forgot the entry while the fill was out, `record` leaves your edit and removes
  the made password. The assistant hears that the entry may no longer hold the right one.
- A fill that stopped keeps a scrubbed copy of the page and the list of fields, as a file that
  copies the entry. It has `isListed: false`, so the Files page leaves it out. nixie keeps the
  newest 50, or as many as `vault_dumps_kept` says.

### Your operations

| Operation                                               | Input                                                                                                     | What to know                                                                                                                                           |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `read-entries`                                          | none                                                                                                      | Every entry and group for the page, cards included                                                                                                     |
| `add`                                                   | a password with 1 to 20 https sites, a username or none, and a value of up to 1,024 characters. Or a card | The value fields are secret input. `groupID` left out means the default group. No tap                                                                  |
| `edit`                                                  | `entryID`, `groupID?`, `password?`                                                                        | A new password takes no tap, and has the effect `end-locked` when the entry is locked. A move that widens has `widen-group`. A card takes only a group |
| `forget`                                                | `entryID`                                                                                                 | Adds `end-locked` for a locked entry                                                                                                                   |
| `lock`                                                  | `entryID`                                                                                                 | No tap. Refused with `no-lock` until `set-up-lock` has run, so the page runs that first                                                                |
| `unlock`                                                | `entryID`                                                                                                 | Uses the key of its own tap, in `apply`                                                                                                                |
| `set-up-lock`, `add-lock-copy`, `replace-recovery-copy` | as in [the vault's locks](vault-locks.md)                                                                 | Your browser makes the keys. nixie gets the public half and encrypted copies                                                                           |
| `add-group`, `remove-group`, `set-default-group`        | a name of 1 to 32 lowercase letters, digits and hyphens, or a `groupID`                                   | A group that holds entries, or is the default, isn't removed                                                                                           |

A label is up to 200 characters, and a username up to 320. To change either or a card's values, you
forget the entry and add it again. You can add a site with `vault.add-site`.

### Locks

[The vault's locks](vault-locks.md) are built: the key pair, the recovery code, what a tap opens and
the three operations that set them up. This page adds what you press.

- `vault.lock` calls `vault.entries.lock(tx, refs)`, and `vault.unlock` calls
  `vault.entries.unlock(tx, ref)`. A card is one secret, so one tap opens all of it.
- Give `opens` a line for `vault.unlock`, `vault.sign-in` and `vault.change-password`, and one for
  an `edit` that replaces a locked password. An operation with no line opens nothing. The vault adds
  these itself, as it does for `secrets.reveal`. The app adds only the wallet's.
- The line for a password change names two secrets, the entry's own and the new one. `apply` keeps
  the ref of the new one on the entry's row, where the line reads it when the fill asks.
- `vault.canHoldSecret` keeps every event of the vault out of the scrub and out of an export. The
  events of entries and groups hold no part of a lock, so narrow it to the events of the locks.

### A forget

```ts
apply: async (tx, { entryID }) => {
  const entry = await readEntry(tx, entryID);

  await removeSecrets(tx, entry); // and the key of its lock
  await tx.withdrawQuestions(entry.subject);
  await browser.clearSite(tx.wired, entry.sites); // the computer notes them and clears them
  await tx.forget(entry.subject); // its words, its failed pages, the results that opened it
},
```

- The computer clears the cookies and storage of those sites as soon as it can, and before any other
  act. A sleeping desktop with nothing left to open it by clears them when it is next opened.
- It clears a site that another entry also has. The assistant signs in again with that one.
- A card has no site, so nothing is cleared for it.

### Events and tables

| Event                                                           | Clear                                                             | Sealed                        |
| --------------------------------------------------------------- | ----------------------------------------------------------------- | ----------------------------- |
| `vault.entry-added`, on the entry                               | the kind, the group, whose it is, whether pending                 | the label, username and sites |
| `vault.entry-changed`, on the entry                             | the group, whether pending, its version, the names of its secrets | the sites                     |
| `vault.entry-overdue`, on the entry                             | nothing                                                           | nothing                       |
| `vault.group-added`, `vault.group-removed`, `vault.default-set` | the group                                                         | the name                      |
| `vault.page-kept`, on the page of a failed fill                 | its file                                                          | the list of fields            |

The locks have [events of their own](vault-locks.md#what-is-stored). The new tables are
`vault_entries`, `vault_entry_sites`, `vault_groups` and `vault_failed_fills`. An entry's row holds
its secret refs and its version. No table and no event holds a value.

### What you see

- **Entries** show the label, group, sites and username, with a mark for a card, a locked entry and
  a pending one. Each row has Reveal, Lock or Unlock, Forget, a group picker and New password.
  Forget asks you to confirm. A forgotten entry stays in the list as "Forgotten entry", with no
  words. A screen reader also hears its short ID. While the wallet is off, a card shows its label
  and facts with no buttons, and nixie refuses to reveal it, forget it or change it.
- **Reveal** takes one tap and shows the value until you hide it or leave the page. The page keeps
  no copy. A card shows as its number, expiry and code on one line. When what the entry keeps can't
  be read as a card, the page says so and shows none of it.
- **Add an entry** and **Add a card** are two forms. The first has a box for "The assistant made
  this account". The card form asks for a label, the number, the expiry and the code, and says to
  set a spending limit at your bank.
- **Groups** lists each group with how many entries it holds and which is the default. You add one
  there, make one the default, and remove one that is empty.
- **The locks** have a page already, with the recovery code and the passkeys that open nothing. It
  becomes a section of this page. Your first press of Lock sets the locks up with one tap, and then
  locks the entry.
- **An unfinished sign-up** is told once, after 7 days, with the items that wait for you, and makes
  no sound. The vault exports `waiting` for the [notifications](notifications.md) feature, with
  `wakesOn: ['vault.entry']`.
- The page watches `vault.` events, and lists `vault.add`, `vault.edit` and `secrets.reveal` among
  the operations whose values it erases from memory.

### When something arrives in the middle

| Arrives                     | A fill                                                                                                                        |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| a forget of its entry       | One that is out ends, and what it did at the site stays. A queued one is refused with `unknown-entry`                         |
| a pause                     | One that is out ends. A queued one waits, and a locked one asks for your passkey again after the resume                       |
| a crash after the first key | It ends as failed, and says that the site may have taken it. A sign-up stays pending, and a password change keeps the old one |
| a restart while it waits    | The computer slept, which closed the page. The fill is refused with `page-changed`, and the assistant opens the page again    |
| a silent browser            | The time limit ends it, as a crash after the first key does                                                                   |
| the same request twice      | The second waits its turn, and finds that the page changed. On a page that stayed, it types and submits again                 |

### What the wallet gets

```ts
interface Card {
  readonly entry: SubjectRef;
  readonly group: SubjectRef;
  readonly label: string;
  readonly version: number;
  readonly isLocked: boolean;
  readonly refs: readonly string[]; // names its one secret, and opens nothing
}

vault.readCard; // WiredReadPort<[entryID], Card | null>
vault.listCards; // WiredReadPort<[], readonly Card[]>
vault.sealCard; // (card) => { number, expiry, code }, each still closed. A fill opens them at the approved shop
```

Each of the three closed handles names the card's one secret and
[one part of it](../core/page-fills.md#one-part-to-a-field). The scrub looks for the number, and for
the code where its digits stand alone. It never looks for the expiry, because a date matches too
many other texts.

## How it's built

All of it is built, on the ports of the [computer](computer.md). [The wallet](wallet.md) adds its
own line to `opens`, and [notifications](notifications.md) reads `waiting`. [Mail](mail.md) brings
the advice to reset a password by mail.

These v1 tests come across, each beside the code it tests:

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

One is new. A change of a password that the page refuses leaves the old one and no other.

`bun verify` proves it with `sign-in-to-account` and `sign-up-for-account`, then by locking an entry
on the page, signing in with it from a conversation, and answering its card with a passkey.
