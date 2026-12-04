# Accounts and sign-in

- **Status:** agreed
- **Decision records:** [0057](../../decisions/0057-every-optional-feature-has-a-switch.md)
- **Work items:**
  [the assistant's own email and accounts](https://linear.app/zgeoff/issue/GEO-2731). It builds on
  [the computer](../../architecture/connectors/computer.md).

The assistant gets accounts of its own. It signs up for them, signs in to them in its browser and
resets their passwords, and never sees a password. Its [mailbox](../../architecture/core/mailbox.md)
is each account's username and way back in, and its [phone](../../architecture/connectors/phone.md)
takes a site's text codes.

[The vault](../../architecture/connectors/vault.md) holds the entries and the groups, and signs in
to an entry with `account.sign_in`, `account.add_origin` and `account.inspect`. This design adds
what is left: `account.sign_up`, `account.rotate`, entries that wait for a first sign-in, and the
debug dump of a fill that did not work. [The wallet](wallet.md) fills cards the same way, and an
entry can be [locked](locked-entries.md).

Read it to build the third stage of the work item, within the choices under
[Builder decides](#builder-decides).

## Contracts

### The tools

```ts
account.sign_up({
  tab: 't1',
  label: 'library card',
  username: 'nix@example.net',
  submit: 'E9',
  passwordRules: { maxLength: 20, symbols: false }, // optional: the site's stated rules
  group: 'nix', // optional: an existing group; the default group when left out
});
// → { status: 'signed_in', account: 'a7q2m9x4kd', state: 'ready', … the sign_in result's fields }
//   state is 'ready' for signed_in and next_step, else 'pending'. The broker makes the password, fills every
//   new-password field with it and an email or username field with the username, and keeps the
//   tab's origin as the entry's one origin. The assistant fills any other field, such as a name,
//   with computer.browser_fill first. Without passwordRules the password is 24 characters with symbols.

account.rotate({ tab: 't1', account: 'a7q2m9x4kd', submit: 'E4', passwordRules });
// on the change-password page: fills the current-password field with the current password and every
// new-password field with a new one, then clicks submit. On a reset page, which holds new-password
// fields and no current-password field, it fills the new ones alone.
// → { status: 'changed', account: 'a7q2m9x4kd', … } when the page navigated, else { status: 'filled', … }
```

`account.inspect` also takes `kind: 'card'` for the wallet, and `dump: true`, which returns the page
dump's file name beside the report.

These refusals are new. `sign_up` and `rotate` also refuse with the built ones that fit them.

| Refusal           | Tools           | When                                         |
| ----------------- | --------------- | -------------------------------------------- |
| `BAD_RULES`       | sign_up, rotate | `maxLength` outside 8 to 64                  |
| `UNKNOWN_GROUP`   | sign_up         | no group has that name                       |
| `NOT_OWN_ACCOUNT` | rotate          | the entry is not the assistant's own account |

```ts
// vault module: the effects the new tools declare
// account.sign_up: ['account_create'], queued; destination: the tab's site place.
// account.rotate: ['sign_in'], queued, as sign_in.
// The vault part adds account_create to effectNames, and to the effects that a trusted place at act
// never allows, beside spend and account_origin.
```

### The rest of the vault

```ts
// vault module: what the sign-up adds to the built vault
// records: vault.entry_ready, and account.fill_failed
// VaultEntry gains placeID, set to the trusted place of the first origin's site (a card has none),
//   and state 'pending', which the built vault holds as 'ready' or 'forgotten' only.
```

### The fill frame

The built fill frame fills the `username`, `email` and `password` roles. This design adds the
`current_password` and `new_password` roles to `FillRole`, where `new_password` fills every
new-password field, and adds `kind: 'card'` and `isDump` to the `inspect` op, which then returns
`dump: string | null` beside the report.

## Constraints

Secrets:

- A page that shows a filled password as text can put it in a screenshot. nixie accepts that for
  passwords, and the acceptance test leaves screenshots out of its search for a password.
- The redaction of results also covers pending entries.
- The desktop stream that you watch shows a filled page as it is. Only a signed-in client watches.

Filling:

- A sign-up that shows a CAPTCHA or a check that wants a person stops, and the assistant calls
  `computer.handover` with the reason. A sign-up that asks for a phone number gets the assistant's
  own number while the phone is on. With the phone off, or on a site that refuses the number, the
  assistant hands over the same way.
- The sign-up tab stays open across turns, so the assistant finishes a sign-up after the mail or
  text with its code arrives.
- `sign_up` and `add_origin` still ask at an `act` place, and a call that reads a locked entry's
  secret still asks for a fresh tap.

Entry state:

- The broker writes a `sign_up`'s pending entry before it sends the fill frame. When the guest
  refuses, it has filled nothing and the site never saw the password, so the broker removes the
  entry.
- A `sign_up` entry turns `ready` when the sign-up reaches `signed_in` or `next_step`. Otherwise it
  stays `pending` until its first `sign_in` does. A pending entry signs in like a ready one.
- After `pending_notice_after` with no sign-in, a pending entry raises a push notice that counts it
  with the other items that wait, and its link opens the proposals page. Keep or forget the entry on
  the vault screen. nixie never forgets a filled entry on its own.
- Forgetting an entry also clears the site's cookies and storage in the browser profile. The built
  erasure of the entry does not do that yet.
- `account.fill_failed` is declared in `ErasableRecordKinds`, the server record-kind map and one
  descriptor list, with its erasable fields.
- An entry holds one password. A `rotate` that returns `changed` makes the new password the secret,
  and one that returns `filled` keeps the old one.
- The `filled` message of a `sign_in` on an entry the assistant owns already tells it to reset the
  password through its mailbox, then call `rotate` on the reset page.
- `rotate` refuses with `NOT_OWN_ACCOUNT` on an entry without `isAssistantOwned`. A login name alone
  doesn't show where the site sends its reset mail.
- A page can fake a `changed` result by navigating away from a refused password, so the entry can
  end up holding a password the site never took. The next sign-in then fails, and the reset puts the
  account right with no step of yours.

Groups:

- `sign_up` matches a `vaultGroups` rule on the group it names, or the default group, which its
  prepare hook resolves before the decision. `wallet.pay` matches on the card's group.

Debugging a fill:

- Each fill that refuses with a report, or returns `filled`, writes an `account.fill_failed` record
  with the tool, the account, the origin, the report and the name of a page dump. The report's URL
  and labels are erasable fields.
- With that record, nixie writes a page dump to `debug/fill/<record ID>.tar.zst` in its data folder,
  for a developer on the server to unpack. It holds the tab's MHTML snapshot with every frame, each
  frame's DOM, the accessibility tree, the URLs the page requested, the console log, the report, and
  a screenshot unless a card field was filled. The guest takes the dump from a copy of the page in
  which every input's value reads as dots, and sends it to the server. The server runs the redaction
  pass over the whole dump, the requested URLs and the console log included, before it writes the
  file, so every vault secret the server can read is dotted out. A locked secret outside an open
  attempt can't be looked for, as locked-entries.md says.
- nixie keeps the newest `dumps_kept` page dumps and deletes older ones. Forgetting an
  `account.fill_failed` record deletes its dump. The model never reads a dump.

## Decisions

- **The assistant can reset its own passwords.** Its mailbox is the way back in to every account it
  signed up for, so it resets those alone, and asks you about any other account. The vault keeps
  secrets out of the model's context; it can't stop the assistant from using its own mail.
- **An entry holds one password, and a reset recovers a wrong one.** A page can make a rotate look
  like it worked when the site kept the old password. A mail reset fixes that with no step of yours,
  where keeping both passwords would ask you to pick one after every rotate.

## Builder decides

- How the broker makes a password, within the rules it gets.
- The tools' descriptions and the refusal wording.

## Out of scope

- Two-factor apps and passkeys for the assistant's accounts.
- Solving a CAPTCHA. The assistant hands the desktop over to you.
- Rotating or resetting an account that isn't the assistant's own. You keep that password current
  with `vault.update`.

## Open questions

- **Do sign-ups accept the number?** Some sites refuse a number they class as VoIP. The provider's
  line-type lookup on the number, then the assistant's first sign-ups, settle it. Until then, a
  refused number hands over to you.
