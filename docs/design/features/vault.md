# The vault

The vault keeps your passwords and cards. nixie types them into pages, and neither the assistant nor
any page it reads back ever shows them.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                       | In v2                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| You add, group, reveal and forget entries on the Vault page. You change an entry's group and its password. A card's values never change, and neither do a label, a username or, by hand, the sites                    | Kept                                                                                                                                                                    |
| The assistant lists accounts by label, group, sites and username                                                                                                                                                      | Kept                                                                                                                                                                    |
| It signs in: nixie types the username and password and presses the control in one step                                                                                                                                | Kept                                                                                                                                                                    |
| It signs up: nixie makes a password within the site's rules, saves the entry first, then types it                                                                                                                     | Kept                                                                                                                                                                    |
| A sign-up that never reached the form removes its entry. One that may have reached it stays as pending, until a first sign-in works. A notice tells you once, after 7 days                                            | Kept                                                                                                                                                                    |
| It changes a password, and swaps the stored one only when the page moved on. It works on a reset page with no field for the old one, and a locked entry stays locked under the same key                               | Changed: once a key was typed, nixie keeps both passwords until a sign-in with the new one works or you say which is right, because a page that moved on proves nothing |
| It adds the site a tab shows to an entry, which always asks                                                                                                                                                           | Kept: it widens access                                                                                                                                                  |
| A password goes only to the entry's own sites, as the browser reports them                                                                                                                                            | Kept                                                                                                                                                                    |
| An act approved for one version of an entry is refused when the entry changed                                                                                                                                         | Kept                                                                                                                                                                    |
| It can inspect a form to see which field gets what, and why a fill failed                                                                                                                                             | Kept                                                                                                                                                                    |
| A failed fill keeps a scrubbed copy of the page, 50 at most                                                                                                                                                           | Kept                                                                                                                                                                    |
| A password too short to scrub from results carries a warning, and a locked one says its length is unknown                                                                                                             | Kept                                                                                                                                                                    |
| A rule can name one entry or a group. Moving an entry into a group with wider rules takes a tap                                                                                                                       | Kept                                                                                                                                                                    |
| You lock an entry, and nixie can't open it without your passkey. The first lock shows a recovery code once                                                                                                            | Kept                                                                                                                                                                    |
| A second passkey can hold its own copy of the lock key. nixie won't revoke the last one that opens a locked entry                                                                                                     | Kept                                                                                                                                                                    |
| A fresh tap reveals any entry, unlocks one, replaces or forgets a locked one, sets up the lock and replaces the recovery code. Forgetting an unlocked entry takes a tap, which a recent one covers. Adding takes none | Kept                                                                                                                                                                    |
| Forgetting an entry destroys its keys, waits for a fill in progress and clears the site's cookies and storage. The forget stays open and tries again while the clear fails                                            | Kept. The words go at once, and only the clear stays open                                                                                                               |
| A made password never appears in a result, an event or a log                                                                                                                                                          | Kept                                                                                                                                                                    |
| The standard rules sign in at once. They sign up at once on a site you know or a task names, and ask elsewhere. They ask before changing the password of an account you made                                          | Kept. An entry says who made it, and a change to one of yours has an effect of its own for the rule                                                                     |
| A group that holds entries, or is the default, can't be removed                                                                                                                                                       | Kept                                                                                                                                                                    |
| The key a tap opens lives 2 minutes in memory, and goes on a pause, a stop, a denial or a restart                                                                                                                     | Kept. A resume doesn't bring it back                                                                                                                                    |
| With the vault off, a passkey that holds a copy of a lock or an entry's key can't be removed                                                                                                                          | Kept. The secrets service owns the lock, so it holds without the vault                                                                                                  |

## The feature in code

```ts
await act('vault.sign-in', { view: 'vue_3k9a', account: 'acc_7k2d', submit: 'E9', waitMs: 60_000 });
// → { status: 'signed-in' | 'next-step' | 'not-taken', after: { text } }
//   refused: { kind: 'wrong-site' | 'no-field' | 'account-changed' | 'view-changed' }

await act('vault.sign-up', {
  view: 'vue_3k9a',
  label: 'Tide shop',
  username,
  passwordRules: { maxLength: 20 },
  submit: 'E9',
  waitMs: 60_000,
});
```

```ts
const kit = defineFeature<VaultTables>()({
  name: 'vault',
  subjects: { entry: { shortIDPrefix: 'acc' }, group: { shortIDPrefix: 'grp' } },
  migrations: VAULT_MIGRATIONS,
  uses: {
    passwords: secrets.use({ type: 'password', isRevealable: true }),
    cards: secrets.use({ type: 'card', isRevealable: true }), // the number, the expiry and the code are three secrets
    files: files.use(),
    messages: threads.messages.use({}),
  },
});

// Sign-up, inside the operation's apply. The vault never holds the password it asks for.
const { ref, isTooShortToScrub } = await kit.uses.passwords.put(tx, {
  make: input.passwordRules, // { maxLength?, symbols? }
  label: input.label,
  sites: { origins: [view.origin], methods: [], placement: { kind: 'typed' } },
});

// Every fill is a send with `contacts: []`, which takes the desktop's lane.
const report = await ports.fill({
  attempt: context, // names the action, and so the tap of a locked entry
  tab: view.tab,
  values: [{ control: 'E4', value: entry.username }],
  fields: [{ control: 'E5', secret: kit.uses.passwords.seal(entry.ref) }],
  submit: intent.submit,
});
// → { kind: 'filled', hasFilled: true, page } or { kind: 'stopped', hasFilled, at, page }
```

A changed password is a second secret, made in `apply` with `lockWith: entry.ref`, so it takes the
lock of a locked entry. One fill types the old one and the new one. When nothing was typed, `record`
removes the new one. After that the entry keeps both refs, and the assistant hears that both are
kept. A sign-in with the new one that works removes the old one, and so does your answer on the
Vault page. When you edited the entry's password meanwhile, `record` keeps your edit as the entry's
password, keeps the made one beside it, and says so.

```ts
await kit.uses.passwords.lock(tx, [entry.ref]); // → { lockID }. nixie then can't open it
await kit.uses.passwords.unlock(tx, entry.ref); // with the key that this action's tap opened

// The distribution.
secrets.create({
  opens: {
    'vault.sign-in': vault.readRefsToOpen,
    'vault.change-password': vault.readRefsToOpen,
    'vault.unlock': vault.readRefsToOpen,
  },
  // …
});
createDevices({
  readPasskeyNeeds: secrets.readPasskeyNeeds, // what stops the last passkey from going
  onPasskeyAdded: [secrets.handlePasskeyAdded],
  onPasskeyEnd: [secrets.handlePasskeyEnd],
  // …
});
createRules({
  consent: {
    alwaysAsk: ['vault.add-site', 'vault.open-locked'],
    tapLevels: {
      'vault.open-locked': 'fresh', // also unlocks one
      'vault.lock': 'fresh',
      'vault.end-locked': 'fresh', // replaces or forgets a locked one
      'vault.forget': 'recent',
      'vault.widen-group': 'recent',
    },
    // …
  },
});
```

- **Operations.** The assistant has `vault.list`, `vault.inspect`, `vault.sign-in`, `vault.sign-up`,
  `vault.change-password` and `vault.add-site`. You alone have `vault.add`, `vault.edit`,
  `vault.pick-password`, `vault.lock`, `vault.unlock`, `vault.forget` and the group operations.
- **The page also calls the secrets service**, which owns `secrets.reveal`, `secrets.set-up-lock`,
  `secrets.add-lock-copy` and `secrets.replace-recovery-copy`. The vault never sees a value or a
  copy of the lock's key.
- **What a rule sees.** `uses` names the entry, its group and the desktop, and `destinations` names
  the site.
- **Moving an entry** to another group has the effect `vault.widen-group` when
  `isWider(wired, from, to)` is true. The distribution wires that port to `rules.isWider`.
- **A forget** erases the entry and its values at once. Its send then clears the site's cookies in
  the desktop's lane, after a fill in progress, and goes on trying while the clear fails.
- **A changed entry** withdraws its open cards with `tx.withdrawQuestions`.
- **Stored.** An entry's label, username and sites. Values are only in the secrets service. A failed
  fill's page is a file that copies the entry.
- **After a restart.** A sign-in that may have gone out has no probe: nixie asks, because a wrong
  guess can lock an account. A locked fill that hadn't started asks for your passkey again.

## The core designs it uses

- [Secrets](../core/secrets.md): made values, their sites, and `secrets.reveal`.
- [Locked secrets](../core/locked-secrets.md): locks, recovery, the tap that opens one, and page
  fills.
- [Devices and taps](../core/devices-and-taps.md): passkeys, and what stops the last one from going.
- [Rules](../core/rules.md): `alwaysAsk` and `tapLevels`.
- [Sends](../core/sends.md): the desktop's lane, and a clear that tries again.
- [Events and forgetting](../core/events-and-forgetting.md): what a forget erases. A backup is then
  due.
