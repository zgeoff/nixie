# Signed-in browsers and passkeys

## What you get

You see every browser that is signed in to nixie on one page. You name them, sign any of them out
from any other, and sign in a new one with a code. The same page lists your passkeys, which prove
that you are there when something matters. One tap of a passkey covers that browser for the next ten
minutes. A browser left open can cover itself after a time you set.

If you lose a phone, you deal with it from a laptop. If you lose every passkey, one command on the
machine that runs nixie lets you start again.

## The feature in code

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
  onPasskeyAdded: [vault.handlePasskeyAdded],
  onPasskeyEnd: [vault.handlePasskeyEnd],
  readPasskeyNeeds: vault.readPasskeyNeeds, // null in a nixie with no vault

  // Each of these comes with the feature it names.
  onSessionEnd: [notifications.handleSessionEnd, screens.handleSessionEnd, calls.handleSessionEnd],
  onLockByHand: [calls.handleLock],
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],

  tapMinutes: 10, // NEW, in devices: how long a recent tap covers. Ten when left out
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
host is asked for no tap.

```sh
# On the machine that runs nixie
nixie enrol-code                        # a code that signs a browser in, or adds a passkey to one
nixie sessions                          # NEW: the list, as JSON
nixie session-label <session_id> <name> # NEW
nixie passkeys                          # NEW: the list, as JSON
nixie passkeys revoke <passkey_id>      # NEW: with no tap, for when every passkey is lost
```

## What changes from v1, and why

- **One page in place of two.** v1 has a Devices page and a Passkeys page. A lost phone needs both,
  because you sign the phone out and remove its passkey, so both lists are on one page.
- **You can rename a browser, and get a code for a full browser, on the page.** v1 needs a command
  on the host for the name, and its page makes a code only for a screen.
- **The page says when a browser was last used, whether it is locked, and which browser signed it
  in.** With several laptops, those are what tell you which one to sign out.
- **One kind of code from the host signs you in and lets you add a passkey.** v1 has a second
  command, `passkey-code`. A browser that is signed in already takes a code from `nixie enrol-code`
  for a passkey too, so you needn't sign out first.
- **A passkey works at `http://localhost`.** nixie on your own machine can then have one with no
  domain name.
- **A call ends when any browser signs out the one it is on.** v1 ends it only when that browser
  signs itself out, and a lost phone can't do that.

Everything else stays as in v1. These are easy to overlook:

- A session ends after 30 idle days.
- A removed passkey stays on the list, with the day it ended.
- nixie refuses to remove a passkey that something locked still needs.
- Locking a browser takes no tap, but needs a live passkey, so that you can always unlock it.
- "Lock now" covers the page at once when the browser is offline, and tells nixie later.
- With an automatic lock set, notifications leave out their details.
- A message keeps the name that its browser had when you sent it.
- Two browsers with the same name also show their short IDs.

## A choice only you can make

**When you sign out of the browser you are using, should the browsers that it signed in stay?**
Today they all end, as they do when you sign a browser out from another one.

- **They stay (my pick).** Signing yourself out is tidying up. If your laptop set up a tablet in the
  hall, the tablet goes on working. Signing a browser out from another one still ends everything
  under it, because that is what you do to a browser you no longer trust. The cost is two meanings
  of "sign out", so each button says which it does.
- **They end.** One rule covers both buttons. The header's "Sign out" then has to name the others
  before it signs you out.

This page describes the second, which is built. The first changes `devices.sign-out` alone: it ends
its own session and that session's unused codes.

## The detail a builder needs

### Operations

| Operation                     | Input                                  | Output                                                               | Refuses                                   |
| ----------------------------- | -------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------- |
| `devices.issue-code`          | `clientActionID`, `sessionKind?`       | `issued` with `code` and `expiresAtMs`, or `reused`                  | `wrong-session`                           |
| `devices.list`                | none                                   | the live sessions, oldest first                                      |                                           |
| `devices.rename`              | `sessionID`, `deviceName` (1–100)      | `null`                                                               | `not-found`                               |
| `devices.revoke`              | `sessionID`                            | `ended`, the name of each session it ended, `null` for no name       | `not-found`                               |
| `devices.sign-out`            | none                                   | the same                                                             |                                           |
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

- `devices.revoke` and `devices.sign-out` end the session, every session that its codes signed in,
  the ones under those, and every unused code of each, in one commit.
- Each `onSessionEnd` hook writes in that commit. The browser's notifications go with it, its live
  views close, and an approval that it sent and nixie hadn't finished writes nothing.
- Nothing you asked for through that browser is called off. A task you started from it goes on,
  because you are talking to the same nixie from every browser.
- A session that goes 30 days without use ends alone.
- Restoring a backup ends every session, and you sign in again with a code from the host.

### The page

**Browsers.** The browser you are using comes first and says "This browser". Each other row has its
name, when it was last used, "Locked" when it is, and "Signed in from" with a name when another
browser made its code. A session of a kind other than the first shows its kind.

- "Rename" edits the name in place.
- "Sign out" is on each row but your own. For your own, use the button in the header.
- Before you confirm, the page names every browser that ends too, which it works out from
  `issuedOn`. Afterwards it names what `ended` returned, because one may have signed in meanwhile.
- The header's "Sign out" names them as well, and asks first when there are any. NEW, in the web
  client's shell.
- "Sign in another browser" shows the code, the address to open and when the code ends. nixie never
  shows a code twice: `reused` offers a new one. Leaving the page drops it.
- The button makes a code for the first kind of session only. A code for a wall screen is on the
  wall screens page, so this page names no other feature.

**Passkeys.** Each row has its label, whether it is synced between your devices, how it was allowed,
when it was added and when it was last used. Removed ones are at the end, with the day they ended.

- "Add a passkey" asks for a label, then a tap of one you have. With none, it asks for a code from
  `nixie enrol-code`.
- A passkey with something in `neededFor` has no "Remove", and says what needs it.
- "Remove" on a passkey that is synced says that this doesn't delete it from your password manager.
- After you add a passkey in a session from a host code, the page offers to remove the others. When
  something is locked, it asks for the recovery code first, and says that those stay closed until
  you type it.

**Automatic lock.** The page takes a number of minutes, or off, for the browser you are using. It
shows only while you have a passkey. The form is on the `/lock` page today. Move it here, and drop
"Lock" from the menu, so that one page holds all of this. "Lock now" stays in the header.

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
- **You press "Sign out" twice, or from two browsers.** The second answers `not-found`, and the page
  reads the list again and shows no error.
- **A secret is locked while you confirm a removal.** `needed` comes back with what needs the
  passkey, and the page shows that in place of the button.
- **The tap is dismissed.** Nothing changes, and the button works again.

## How it's built

The operations, tables, hooks, enrolment form, passkey dialog, cover and "Lock now" are built. These
steps are left:

1. Add the page with the browsers: list, rename, sign out and code.
2. Name what else ends in the header's "Sign out".
3. Add the passkeys. The code that adds a second one is in the web client's locked secrets folder.
   Move it beside the passkey dialog, where this page can call it, and leave the copy of the lock's
   key to the vault.
4. Move the automatic lock form here.
5. Grant the host the four operations and add the commands. They go to the running nixie over its
   local socket, as `nixie enrol-code` does. A removal that something locked still needs is refused
   there too, and the command prints what needs it.
6. Add `tapMinutes`, in place of the constant.
7. Give `createDevices` its three passkey hooks from the vault when the locks move there.

Each `onSessionEnd`, `onLockByHand` and `whileLocked` entry comes with its own feature.

Tests:

- Port what these v1 tests prove: `apps/web/src/device/add-device-page.test.tsx`,
  `apps/web/src/passkey/passkey-list.test.tsx`, the `passkey-add-form` tests beside it, and
  `apps/web/src/routes/passkeys.browser.test.ts`.
- Port the v1 tests of the commands: `create-session-commands.heavy.test.ts` and
  `create-passkey-commands.heavy.test.ts` in `apps/server/src/cli/`.
- The rules behind the operations are proven in `modules/devices/src`, so add there only a test of
  `tapMinutes`.
- Add page tests for a sign-out that names two levels of browsers, one that ended a browser the page
  hadn't seen, `reused`, a removal refused with `needed`, and two rows with one name.

Add a `feature-devices` journey to `bun verify`: make a code, sign in a second browser with it,
rename it, sign it out from the first, and see its page go to the enrolment form. The existing
`feature-sign-in`, `feature-lock` and `feature-locked-secrets` journeys cover enrolment, the lock
and a first passkey. A second passkey needs a real device, because a tab's virtual authenticator
refuses to hold two.

The core pages own the rest: [devices, passkeys and taps](../core/devices-and-taps.md),
[the browser lock](../core/browser-lock.md) and [rules](../core/rules.md) for `tapLevels`.
