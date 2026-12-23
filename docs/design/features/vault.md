# The vault

The vault keeps your passwords and cards. nixie types them into pages, and neither the assistant nor
any page it reads back ever shows them.

## Behaviours

| Behaviour in v1                                                                                                                                                                                                       | In v2                                                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| You add, group, reveal and forget entries on the Vault page. You change an entry's group and its password. A card's values never change, and neither do a label, a username or, by hand, the sites                    | Kept                                                                                                |
| The assistant lists accounts by label, group, sites and username                                                                                                                                                      | Kept                                                                                                |
| It signs in: nixie types the username and password and presses the control in one step                                                                                                                                | Kept                                                                                                |
| It signs up: nixie makes a password within the site's rules, saves the entry first, then types it                                                                                                                     | Kept                                                                                                |
| A sign-up that never reached the form removes its entry. One that may have reached it stays as pending, until a first sign-in works. A notice tells you once, after 7 days                                            | Kept                                                                                                |
| It changes a password, and swaps the stored one only when the page moved on. It works on a reset page with no field for the old one, and a locked entry stays locked under the same key                               | Kept                                                                                                |
| It adds the site a tab shows to an entry, which always asks                                                                                                                                                           | Kept: it widens access                                                                              |
| A password goes only to the entry's own sites, as the browser reports them                                                                                                                                            | Kept                                                                                                |
| An act approved for one version of an entry is refused when the entry changed                                                                                                                                         | Kept                                                                                                |
| It can inspect a form to see which field gets what, and why a fill failed                                                                                                                                             | Kept                                                                                                |
| A failed fill keeps a scrubbed copy of the page, 50 at most                                                                                                                                                           | Kept                                                                                                |
| A password too short to cut out of results carries a warning, and a locked one says its length is unknown                                                                                                             | Kept                                                                                                |
| A rule can name one entry or a group. Moving an entry into a group with wider rules takes a tap                                                                                                                       | Kept                                                                                                |
| You lock an entry, and nixie can't open it without your passkey. The first lock shows a recovery code once                                                                                                            | Kept                                                                                                |
| A second passkey can hold its own copy of the lock key. nixie won't revoke the last one that opens a locked entry                                                                                                     | Kept                                                                                                |
| A fresh tap reveals any entry, unlocks one, replaces or forgets a locked one, sets up the lock and replaces the recovery code. Forgetting an unlocked entry takes a tap, which a recent one covers. Adding takes none | Kept                                                                                                |
| Forgetting an entry destroys its keys, waits for a fill in progress and clears the site's cookies and storage. The forget stays open and tries again while the clear fails                                            | Kept. The words go at once, and only the clear stays open                                           |
| A made password never appears in a result, an event or a log                                                                                                                                                          | Kept                                                                                                |
| The standard rules sign in at once. They sign up at once on a site you know or a task names, and ask elsewhere. They ask before changing the password of an account you made                                          | Kept. An entry says who made it, and a change to one of yours has an effect of its own for the rule |
| A group that holds entries, or is the default, can't be removed                                                                                                                                                       | Kept                                                                                                |
| The key a tap opens lives 2 minutes in memory, and goes on a stop, a denial or a restart                                                                                                                              | Kept                                                                                                |
| With the vault off, a passkey that holds a copy of a lock or an entry's key can't be removed                                                                                                                          | Kept. The refusal comes from stored facts, so it holds without the feature                          |

## The feature in code

```ts
await act('vault.sign-in', { view: 'vue3k', account: 'acc7', submit: 'E9', waitMs: 60_000 });
// → { status: 'signed-in' | 'next-step' | 'not-taken', after: { text } }
//   refused: { kind: 'wrong-site' | 'no-field' | 'account-changed' | 'view-changed' }

await act('vault.sign-up', {
  view: 'vue3k',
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
    passwords: secrets.use({ type: 'password' }),
    cards: secrets.use({ type: 'card' }), // the number, the expiry and the code are three secrets
    files: files.use(),
    messages: threads.messages.use({}),
  },
});

// Sign-up, inside the operation's apply. The vault never holds the password it asks for.
const ref = await kit.uses.passwords.put(tx, {
  make: { length: 24, symbols: true, ...input.passwordRules }, // NEW in place of value
  label: input.label,
  sites: { origins: [view.origin], methods: [], placement: { kind: 'typed' } },
});

// Every fill, inside a send's attempt
const after = await ports.fill({
  tab: view.tab,
  values: [{ control: 'E4', value: entry.username }], // NEW plain values typed in the same step
  fields: [{ control: 'E5', secret: kit.uses.passwords.seal(entry.ref) }],
  submit: intent.submit,
  actionID: intent.actionID, // NEW
  signal: context.signal,
});
```

A changed password is a second secret. The attempt seals the old one and the made one into one fill.
When the page moves on, `record` points the entry at the new ref and removes the old one. When it
doesn't, `record` removes the made one. The made secret of a locked entry takes the old one's lock.
NEW

Locking, on your page alone:

```ts
// The browser makes the key pair and keeps the private half behind your passkey.
await kit.uses.passwords.lock(tx, ref, { publicKey }); // NEW reseals the value; nixie then can't open it
await kit.uses.passwords.unlock(tx, ref); // NEW with the key this action's tap opened

// A fill of a locked secret takes the key of its own action's tap, once, within 2 minutes.
// With none, it throws NeedsUserError, and the approval card asks for your passkey again.

('secrets.reveal'); // { ref } → { value }   NEW the service's own operation, so the vault never sees a value
```

- **Operations.** The assistant has `vault.list`, `vault.inspect`, `vault.sign-in`, `vault.sign-up`,
  `vault.change-password` and `vault.add-site`. You alone have `vault.add`, `vault.edit`,
  `vault.lock`, `vault.unlock`, `vault.forget`, the group operations and `vault.set-up-lock`.
- **What a rule sees.** `uses` names the entry, its group and the desktop, and `destinations` names
  the site. `vault.edit` widens access when a rule in force allows more in the new group.
- **Stored.** An entry's label, username and sites. Values are only in the secrets service. A failed
  fill's page is a file that copies the entry.
- **Passkeys.** The vault keeps each passkey's copy of the lock key. The distribution joins its
  check to sign-in, which asks before it revokes one:

```ts
createDevices({ mayRevokePasskey: [vault.findLastCopyRefusal] }); // NEW
```

- **After a restart.** A sign-in that may have gone out has no probe: nixie asks, because a wrong
  guess can lock an account.

## What it needs from the core

- **Secrets:** made values that can take an existing lock, locked values, a reveal that skips the
  feature, plain values beside sealed ones, and a structured report from a fill. The scrub holds a
  typed value until the tab leaves the page.
- **Passkeys:** a tap tied to one action that carries a key, and a revoke that a feature can refuse.
- **Web server:** the tap's key travels beside the input and never inside it, because the kernel
  stores the input.
- **Backups:** when a lock destroys the old key, the next backup is due at once, or an old copy
  still opens the entry.
- **Kernel:** as built. A changed entry withdraws its open questions with `tx.withdrawQuestions`.
