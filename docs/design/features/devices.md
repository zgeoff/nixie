# Signed-in browsers and passkeys

## What you get

The Devices page lists every browser that is signed in to nixie, and you can sign any of them out
from any other. The Passkeys page lists your passkeys, which prove that you are there when something
matters. One tap of a passkey covers that browser for the next ten minutes. A browser left open can
cover itself after a time you set.

If you lose a phone, you deal with it from a laptop. If you lose every passkey, one command on the
machine that runs nixie lets you start again.

## The whole feature in code

The server half is built, as the core service `modules/devices`. This feature adds the two pages.

```ts
// Your pages, at /devices and /passkeys. NEW, in apps/web/src/features/devices
await act('devices.list', {});
// → [{ sessionID, sessionKind: 'app', deviceName: 'Shed laptop', isThisOne: true, … }, …]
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

- **When you sign a browser out, nixie also signs out every browser that it signed in.** That holds
  whether you do it from that browser or from another one, because the core is built that way.
- **Restoring a backup signs every browser out.** You sign in again with a code from the host,
  because the core is built that way.
- **One code from the host signs you in and adds a passkey.** The core is built that way. v1 has a
  second command, `passkey-code`.
- **A code from the host can replace your other passkeys.** The built passkey dialog offers "Remove
  my other passkeys". Without it, you couldn't add a passkey after nixie's address changed, or once
  you have ten.
- **With the vault left out, nixie removes the last passkey without a warning.** An app can leave
  any feature out, and no other feature reads its records, so nixie then knows of no locks. With the
  vault on, nixie refuses to remove a passkey that something locked still needs, as v1 does.
- **A passkey works at `http://localhost` too.** v1 needs an `https` address with a domain name. v2
  serves `http://localhost` by itself until you [set an address](../core/starting.md), and there you
  have to tap a passkey before you can connect anything.

Everything else stays as in v1. These are easy to overlook:

- A session ends after 30 idle days.
- The page makes no code for a browser, and changes no name. The host's commands do both.
- A new passkey takes a code from the host, or a tap of a passkey that you have.
- A removed passkey stays on the list, with the day it ended.
- Locking a browser takes no tap, but needs a live passkey, so that you can always unlock it.
- "Lock now" covers the page at once when the browser is offline, and tells nixie later.
- With an automatic lock set, notifications leave out their details, even while the browser is open.
- A call keeps playing when the browser locks by itself.
- A message keeps the name that its browser had when you sent it.
- Two browsers with the same name also show the start of their session ID, which `nixie sessions`
  prints whole. v1 shows a short ID, which a v2 feature
  [doesn't handle](../../decisions/0074-short-ids-are-global.md).

## The detail a builder needs

### Wiring and who may call what

```ts
// The web module. It has the name, the watch on devices.list and the subject today.
export const devicesModule: WebModule<'devices'> = {
  name: 'devices',
  nav: [
    { label: 'Devices', to: '/devices' }, // NEW
    { label: 'Passkeys', to: '/passkeys' }, // NEW
  ],
  needs: ['devices.list'], // NEW
  routes, // NEW: /devices and /passkeys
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
const devices = createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true }, // the first is what a plain code signs in
    { name: 'reader', actor: actors.reader }, // only with fixed tokens
  ],
  fixedTokens, // digests of the read-only tokens in the settings
  // NEW, an option to build: v1's setting passkey_window_minutes. 10 when left out
  passkeyWindowMinutes: settings.passkeyWindowMinutes,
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

| Who                     | May call                                                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| You, in the app         | `issue-code`, `list`, `revoke`, `sign-out`, `list-passkeys`, `revoke-passkey`, `read-lock`, `lock` and `set-auto-lock` |
| The host's command line | `issue-operator-code`, `sign-out-all`, and NEW: `list`, `rename`, `list-passkeys`, `revoke-passkey`                    |
| A browser not signed in | `enrol`, with a code                                                                                                   |
| A read-only token       | none of them                                                                                                           |
| The assistant or a task | none of them, so this feature has no tools and puts up no card                                                         |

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
nixie enrol-code screen                 # NEW: a code for a wall screen. v1 calls it device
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
| `devices.sign-out`            | none                                   | the same, for the session that asks                                  |                                           |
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
- `devices.sign-out` does the same for the session that asks.
- Each `onSessionEnd` hook writes in that commit. The browser's notifications go with it, its live
  views close, and an approval that it sent and nixie hadn't finished writes nothing.
- Signing a browser out ends the call it carries, whichever browser does it.
- Nothing you asked for through that browser is called off. A task you started from it goes on,
  because you are talking to the same nixie from every browser.
- A session that goes 30 days without use ends alone.
- Restoring a backup ends every session, and you sign in again with a code from the host.

### The two pages

**Devices.** The browser you are using says "This browser". Each other row has the name of its
browser and its kind, "Browser" or "Screen", and "Sign out". For your own, use the button in the
header.

Before you confirm, the page names every browser that ends too, which it works out from `issuedOn`.
It names a younger browser whose maker is gone from the list as one that may end too. When the
browser you are using is one of them, the page says so, and that you then need a code from the host.
Your own row names the browsers that end when you sign it out. Afterwards the page names what
`ended` returned, because one may have signed in meanwhile.

A code for a wall screen is on the wall screens page, so this page names no other feature.

**Passkeys.** Each row has its label, whether it is synced between your devices, how it was allowed,
when it was added and when it was last used. Removed ones stay in the list, with the day they ended.

- "Add a passkey" is one form. It takes a name, which you can leave out, and a code from
  `nixie enrol-code`. With the code empty and a live passkey, the button reads "Add with a passkey",
  and a tap of one allows the new one. When something is locked, the vault's note then says how to
  give the new passkey a copy of the lock's key.
- When nixie's address changed, or ten passkeys are live, the form opens the built dialog, which
  removes the others in the write that adds the new one. So `needed` can't refuse it, and what is
  locked stays closed until you type your recovery code.
- With the vault on, a passkey with something in `neededFor` has no "Remove", and says what needs
  it. The host is refused too.
- "Remove" on a passkey that is synced says that this doesn't delete it from your password manager.
- The Locked secrets page, which is in the menu, says which passkeys open your locked secrets. This
  list doesn't repeat it.

**Automatic lock.** The Passkeys page takes a number of minutes, or off, for the browser you are
using. It shows while you have a passkey, and while a time is set, because a browser still locks
itself after you remove the last passkey. The form is on the `/lock` page today. Move it here, and
drop "Lock" from the menu. It says that notifications hide their details even while the browser is
open, and that a call keeps playing when the browser locks by itself.

**Lock now** stays in the header, and shows only while the page knows of a passkey. The cover says
"Lost your passkey? Sign out and enrol this browser again with a new code." That line is NEW in the
web client.

### What nixie keeps

- Browser names and passkey labels are sealed in the events, and no table holds them. Tables hold
  fingerprints of tokens and codes, never the token or the code.
- The tables are `devices_sessions`, `devices_codes`, `devices_actions`, `devices_refusals` and
  `devices_passkeys`. The pages need no new event, table or migration.
- nixie records a session's use, and a refused token, at most once an hour for each.

### When something arrives in the middle

- **Another browser signs out the one you are looking from.** The live view closes and the page goes
  to the enrolment form.
- **You press "Sign out" twice, or from two browsers.** The second answers with nothing ended, and
  the page reads the list again.
- **With the vault on, a secret is locked while you confirm a removal.** `needed` comes back with
  what needs the passkey, and the page shows that in place of the button.
- **The tap is dismissed.** Nothing changes, and the button works again.

## How it's built

The operations, tables, hooks, enrolment form, passkey dialog, cover and "Lock now" are built. These
steps are left:

1. Add the Devices page: list, and sign out with the names of the browsers that end.
2. Add the Passkeys page: the list, the removal, and the form with both ways to add one.
3. Move the automatic lock form to the Passkeys page, and add its lines and the cover's.
4. Add the setting `passkey_window_minutes`, with an option of `createDevices` for it.
5. Grant the host its operations, add the rule `allow-host-passkey-removal`, and add the commands.
   `nixie enrol-code screen` comes with [wall screens](wall-screens.md), which add its kind of
   session. They go to the running nixie over its local socket, as `nixie enrol-code` does. A
   removal that something locked still needs is refused there too, and the command prints what needs
   it.

Each `onSessionEnd`, `onLockByHand` and `whileLocked` entry comes with its own feature.

Tests:

- Port what these v1 tests prove: `apps/web/src/device/add-device-page.test.tsx`,
  `apps/web/src/passkey/passkey-list.test.tsx`, the `passkey-add-form` tests beside it, and
  `apps/web/src/routes/passkeys.browser.test.ts`.
- Port the v1 tests of the commands: `create-session-commands.heavy.test.ts` and
  `create-passkey-commands.heavy.test.ts` in `apps/server/src/cli/`.
- The rules behind the operations are proven in `modules/devices/src`, so add nothing there but a
  test of the new option.
- The page tests cover a sign-out that names every browser that ends, one that may end a browser
  whose maker is gone, a removal refused with `needed`, two rows with one name, and a passkey added
  with a code and with a tap.
- Add a test that `nixie passkeys revoke` ends a passkey with nobody signed in, and asks nothing.

Add a `feature-devices` map to `bun verify`: sign in a second browser with a code from the host,
sign it out from the first, and see its page go to the enrolment form. The existing
`feature-sign-in`, `feature-lock` and `feature-locked-secrets` journeys cover enrolment, the lock
and a first passkey. A second passkey needs a real device, because a tab's virtual authenticator
refuses to hold two.

The core pages own the rest: [devices, passkeys and taps](../core/devices-and-taps.md),
[the browser lock](../core/browser-lock.md) and [rules](../core/rules.md) for `tapLevels`.
[The vault's locks](./vault-locks.md) has the recovery code, and what needs a passkey.
