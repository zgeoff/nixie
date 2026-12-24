# Signed-in browsers and passkeys

## What you get

You see every browser that is signed in to nixie on one page. You name them, sign any of them out
from any other, and sign in a new one with a code. The same page lists your passkeys, which prove
that you are there when something matters. One tap of a passkey covers that browser for the next ten
minutes. A browser left open can cover itself after a time you set.

If you lose a phone, you deal with it from a laptop. If you lose every passkey, one command on the
machine that runs nixie lets you start again.

## The whole feature in code

The server half is built, as the core service `modules/devices`. This feature adds the page.

```ts
// Your page, at /devices. NEW, in apps/web/src/features/devices
await act('devices.list', {});
// → [{ sessionID, sessionKind: 'app', deviceName: 'Shed laptop', isThisOne: true, lock: 'open',
//      issuedOn: null, createdAtMs, lastUsedAtMs }, …]
await act('devices.rename', { sessionID, deviceName: 'Porch laptop' });
await act('devices.issue-code', { clientActionID }); // → { kind: 'issued', code, expiresAtMs }
await act('devices.revoke', { sessionID }); // → { ended: ['Old phone', 'Hallway tablet'] }

await act('devices.list-passkeys', {});
// → [{ passkeyID, label: 'Phone', isSynced: true, allowedBy: 'host-code', addedAtMs, lastUsedAtMs,
//      endedAtMs: null, neededFor: ['2 locked secrets'] }]
await act('devices.revoke-passkey', { passkeyID }); // a fresh tap

await act('devices.read-lock', {}); // → { isLocked: false, afterMinutes: 10, … }
await act('devices.set-auto-lock', { afterMinutes: 10 }); // a fresh tap
await act('devices.lock', {}); // no tap
```

## What changes from v1, and why

- **One page in place of two.** v1 has a Devices page and a Passkeys page. A lost phone needs both,
  because you sign the phone out and remove its passkey, so both lists are on one page.
- **You can rename a browser, and get a code for a full browser, on the page.** v1 needs a command
  on the host for the name, and its page makes a code only for a screen.
- **One kind of code from the host signs you in and lets you add a passkey.** v1 has a second
  command, `passkey-code`. A browser that is signed in already takes a code from `nixie enrol-code`
  for a passkey too, so you needn't sign out first.
- **A recent tap covers ten minutes, with no setting for it.** v1 lets you set the number. A rule
  can still ask for a fresh tap each time, or for none.
- **On this page, a new passkey takes a code from the host.** v1 also lets a passkey you have allow
  it, on the same page. That way is on the Locked secrets page, which comes with the vault. In a
  nixie with no vault, each new passkey takes a code.
- **A nixie with no vault removes the last passkey without a warning.** It knows of no locks. With
  the vault on, nixie refuses to remove a passkey that something locked still needs, as v1 does.

Two things are additions:

- The page says when a browser was last used and whether it is locked. With several laptops, those
  tell you which one to sign out.
- A passkey works at `http://localhost`, so nixie on your own machine can have one with no domain
  name.

Everything else stays as in v1. These are easy to overlook:

- A session ends after 30 idle days.
- A removed passkey stays on the list, with the day it ended.
- Locking a browser takes no tap, but needs a live passkey, so that you can always unlock it.
- "Lock now" covers the page at once when the browser is offline, and tells nixie later.
- With an automatic lock set, notifications leave out their details, even while the browser is open.
- A call keeps playing when the browser locks by itself.
- A message keeps the name that its browser had when you sent it.
- Two browsers with the same name also show the start of their session ID, which `nixie sessions`
  prints whole. v1 shows a short ID, and in v2 a feature never sees one.

## A choice only you can make

**When you sign out of the browser you are using, should the browsers that it signed in stay?**
Until this feature, they all end, as they do when you sign a browser out from another one.

- **They stay (my pick).** Signing yourself out is tidying up. If your laptop set up a tablet in the
  hall, the tablet goes on working. Signing a browser out from another one still ends everything
  under it, because that is what you do to a browser you no longer trust. The cost is two meanings
  of "sign out", so each button says which it does.
- **They end.** One rule covers both buttons. The header's "Sign out" then has to name the others
  before it signs you out. A covered browser can't read the list, so its cover can only say that
  others end too.

This page describes the first. `devices.sign-out` ends its own session and that session's unused
codes, and `endsDescendants` in `build-sign-out.ts` is the one line that decides it. The second also
needs the names in the header's "Sign out" and other words on the cover.

## The detail a builder needs

### Wiring and who may call what

```ts
// The web module. It has the name, the watch on devices.list and the subject today.
export const devicesModule: WebModule = {
  name: 'devices',
  nav: [{ label: 'Devices', to: '/devices' }], // NEW
  needs: ['devices.list'], // NEW
  routes, // NEW: /devices
  watches: [
    {
      eventKindPrefix: 'devices.',
      // the last two are NEW
      operations: ['devices.list', 'devices.list-passkeys', 'devices.read-lock'],
    },
  ],
  subjects: { types: ['devices.session'], name: nameSessionSubject },
};
```

```ts
// The distribution
const signedIn = createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true }, // the first is what a plain code signs in
    { name: 'reader', actor: actors.reader }, // only with fixed tokens
  ],
  fixedTokens, // digests of the read-only tokens in the settings
  origin,
  transport: WEB_TRANSPORT,

  // What a passkey opens belongs to the vault feature. Devices passes these on, unread.
  passkeyHooks: vault.passkeyHooks, // left out in a nixie with no vault

  // Each of these comes with the feature it names.
  onSessionEnd: [notifications.handleSessionEnd, screens.handleSessionEnd, calls.handleSessionEnd],
  onLockByHand: [calls.handleLock],
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],
});
```

| Who                     | May call                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| You, in the app         | `issue-code`, `list`, `rename`, `revoke`, `sign-out`, `list-passkeys`, `revoke-passkey`, `read-lock`, `lock` and `set-auto-lock` |
| The host's command line | `issue-operator-code`, `sign-out-all`, and NEW: `list`, `rename`, `list-passkeys`, `revoke-passkey`                              |
| A browser not signed in | `enrol`, with a code                                                                                                             |
| A read-only token       | none of them                                                                                                                     |
| The assistant or a task | none of them, so this feature has no tools and puts up no card                                                                   |

The starter rules let a browser enrol (`allow-sign-in`) and the host make a code
(`allow-host-codes`). The distribution's `tapLevels` ask a fresh tap for `devices.revoke-passkey`
and `devices.set-auto-lock`, and no tap for `devices.issue-code`. You can change each of these. The
host is asked for no tap. Removing a passkey can't be undone, so the host needs a rule of its own,
or `nixie passkeys revoke` would wait for a card that nobody can answer:

```ts
// NEW, in the distribution's base rules, which an import from v1 also gets
{ name: 'allow-host-passkey-removal', ruling: 'allow', actors: [actors.host.id],
  effects: ['devices.revoke-passkey'] }
```

```sh
# On the machine that runs nixie
nixie enrol-code                        # a code that signs a browser in, or adds a passkey to one
nixie sessions                          # NEW: the list, as JSON
nixie session-label <session_id> <name> # NEW
nixie passkeys                          # NEW: the list, as JSON
nixie passkeys revoke <passkey_id>      # NEW: with no tap, for when every passkey is lost
```

### Operations

| Operation                     | Input                                  | Output                                                               | Refuses                                   |
| ----------------------------- | -------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| `devices.issue-code`          | `clientActionID`, `sessionKind?`       | `issued` with `code` and `expiresAtMs`, or `reused`                  | `wrong-session`                           |
| `devices.list`                | none                                   | the live sessions, oldest first                                      |                                           |
| `devices.rename`              | `sessionID`, `deviceName` (1–100)      | `null`                                                               | `not-found`                               |
| `devices.revoke`              | `sessionID`                            | `ended`, the name of each session it ended, `null` for no name       | `not-found`                               |
| `devices.sign-out`            | none                                   | the same, for the session that asks alone                            |                                           |
| `devices.list-passkeys`       | none                                   | each passkey, removed ones too                                       |                                           |
| `devices.revoke-passkey`      | `passkeyID`                            | `endedAtMs`                                                          | `not-found`, or `needed` with `neededFor` |
| `devices.read-lock`           | none                                   | `isLocked`, `lockNumber`, `afterMinutes`, `locksAtMs`, `nowMs`       |                                           |
| `devices.lock`                | none                                   | `null`                                                               | `no-passkey`, `wrong-session`             |
| `devices.set-auto-lock`       | `afterMinutes` (1–1440, or `null`)     | `null`                                                               | `wrong-session`                           |
| `devices.enrol`               | `clientActionID`, `code`, `deviceName` | `enrolled` with `sessionID` and `token`, `invalid-code`, or `reused` |                                           |
| `devices.issue-operator-code` | `sessionKind?`                         | `code` and `expiresAtMs`                                             |                                           |
| `devices.sign-out-all`        | none                                   | `ended`, a count                                                     |                                           |

Adding a passkey and unlocking are steps of the session and not operations, because the browser has
to answer a challenge in between: `session.askTap`, `beginPasskey` and `finishPasskey`.

A code works once, for 15 minutes. `invalid-code` covers one that is wrong, used or too old, and the
form says the same for each. nixie holds at most 10 live passkeys.

### Signing out

- `devices.revoke` ends the session, every session that its codes signed in, the ones under those,
  and every unused code of each, in one commit. It walks through a session that ended earlier too.
- `devices.sign-out` ends the session that asks and its unused codes. The browsers it signed in
  stay.
- Each `onSessionEnd` hook writes in that commit. The browser's notifications go with it, its live
  views close, and an approval that it sent and nixie hadn't finished writes nothing.
- Signing a browser out ends the call it carries, whichever browser does it.
- Nothing you asked for through that browser is called off. A task you started from it goes on,
  because you are talking to the same nixie from every browser.
- A session that goes 30 days without use ends alone.
- Restoring a backup ends every session, and you sign in again with a code from the host.

### The page

**Browsers.** The browser you are using comes first and says "This browser". Each other row has its
name, when it was last used, "Locked" when it is, and "Signed in from" with a name when another
browser made its code. When that browser is gone from the list, the row says so. A session of a kind
other than the first shows its kind.

- "Rename" edits the name in place.
- "Sign out" is on each row but your own. For your own, use the button in the header.
- Before you confirm, the page names every browser that ends too, which it works out from
  `issuedOn`. Afterwards it names what `ended` returned, because one may have signed in meanwhile.
- The browser you are using can be one of them, when its code came from the one you sign out. The
  page says so, and that you then need a code from the host.
- The page can't follow `issuedOn` through a browser that has signed out or lapsed. It names each
  younger browser whose maker is gone as one that may end too.
- The header's "Sign out" asks nothing about other browsers, because they stay. Your own row says
  so, and so do the form that you see once you signed out and the cover of a locked browser. NEW, in
  the web client's shell and cover.
- Someone who used your browser may have signed in one of their own from it, and it stays when you
  sign yours out. The form tells you to look at Devices in a browser you trust.
- "Sign in another browser" shows the code, the address to open and when the code ends. nixie never
  shows a code twice: `reused` offers a new one. Leaving the page drops it. A new code doesn't end
  the one before it, and the page says so.
- The button makes a code for the first kind of session only. A code for a wall screen is on the
  wall screens page, so this page names no other feature.

**Passkeys.** Each row has its label, whether it is synced between your devices, how it was allowed,
when it was added and when it was last used. Removed ones are at the end, with the day they ended.

- "Add a passkey" opens the built dialog. It asks for a name, and for a code from `nixie enrol-code`
  unless the code that signed this browser in still counts.
- Beside it, "Add one with a passkey you have" links to the Locked secrets page, where a tap allows
  the new passkey and gives it its copy of the key. The link shows only when the session holds
  `vault.set-up-lock`. A passkey added there takes the name of its browser.
- With the vault on, a passkey with something in `neededFor` has no "Remove", and says what needs
  it.
- "Remove" on a passkey that is synced says that this doesn't delete it from your password manager.
- When a code from the host allows the new passkey, the dialog has a box, "Remove my other
  passkeys". The others end in the write that adds the new one, so `needed` can't refuse it. When
  something is locked, the dialog then says that it stays closed until you give the new passkey a
  copy of the key with your recovery code, and links to the page that does it.
- The Locked secrets page, which is in the menu, says which passkeys open your locked secrets. This
  list doesn't repeat it.

**Automatic lock.** The page takes a number of minutes, or off, for the browser you are using. It
shows while you have a passkey, and while a time is set, because a browser still locks itself after
you remove the last passkey. It has no page of its own, so that one page holds all of this. It says
that notifications hide their details even while the browser is open, and that a call keeps playing
when the browser locks by itself.

**Lock now** stays in the header, and shows only while you have a passkey. It also shows when the
page can't tell, such as offline. The cover says "Lost your passkey? Sign out and enrol this browser
again with a new code." Both are NEW in the web client.

### What nixie keeps

- Browser names and passkey labels are sealed in the events, and no table holds them. Tables hold
  fingerprints of tokens and codes, never the token or the code.
- The tables are `devices_sessions`, `devices_codes`, `devices_actions`, `devices_refusals` and
  `devices_passkeys`. The page needs no new event, table or migration.
- nixie records a session's use, and a refused token, at most once an hour for each.

### When something arrives in the middle

- **Another browser signs out the one you are looking from.** The live view closes and the page goes
  to the enrolment form.
- **A row you are renaming ends.** The rename answers `not-found`, and the row goes.
- **You press "Sign out" twice, or from two browsers.** The second answers with nothing ended, and
  the page reads the list again.
- **With the vault on, a secret is locked while you confirm a removal.** `needed` comes back with
  what needs the passkey, and the page shows that in place of the button.
- **The tap is dismissed.** Nothing changes, and the button works again.

## How it's built

The operations, tables, hooks, enrolment form, passkey dialog, cover and "Lock now" are built. These
steps are left:

1. Add the page with the browsers: list, rename, sign out and code.
2. Make `devices.sign-out` end its own session alone, and say so on your own row and on the cover.
3. Add the passkeys: the list, the removal, the built dialog and the link to Locked secrets.
4. Move the automatic lock form here, and add the lines on the form, the cover and "Lock now".
5. Grant the host the four operations, add the rule `allow-host-passkey-removal`, and add the
   commands. They go to the running nixie over its local socket, as `nixie enrol-code` does. A
   removal that something locked still needs is refused there too, and the command prints what needs
   it.

Each `onSessionEnd`, `onLockByHand` and `whileLocked` entry comes with its own feature.

Tests:

- Port what these v1 tests prove: `apps/web/src/device/add-device-page.test.tsx`,
  `apps/web/src/passkey/passkey-list.test.tsx`, the `passkey-add-form` tests beside it, and
  `apps/web/src/routes/passkeys.browser.test.ts`.
- Port the v1 tests of the commands: `create-session-commands.heavy.test.ts` and
  `create-passkey-commands.heavy.test.ts` in `apps/server/src/cli/`.
- The rules behind the operations are proven in `modules/devices/src`, so add nothing there.
- The page tests cover a sign-out that names every browser that ends, your own among them, one that
  may end a browser whose maker is gone, one that ended a browser the page hadn't seen, `reused`, a
  removal refused with `needed`, two rows with one name, and the link to Locked secrets, which is
  hidden with no vault.
- Add a test that `nixie passkeys revoke` ends a passkey with nobody signed in, and asks nothing.

Add a `feature-devices` map to `bun verify`: make a code, sign in a second browser with it, rename
it, sign it out from the first, and see its page go to the enrolment form. The existing
`feature-sign-in`, `feature-lock` and `feature-locked-secrets` journeys cover enrolment, the lock
and a first passkey. A second passkey needs a real device, because a tab's virtual authenticator
refuses to hold two.

The core pages own the rest: [devices, passkeys and taps](../core/devices-and-taps.md),
[the browser lock](../core/browser-lock.md) and [rules](../core/rules.md) for `tapLevels`.
[The vault's locks](./vault-locks.md) has the recovery code, and what needs a passkey.
