# Signed-in browsers and passkeys

You see every browser that is signed in, sign one out from any other, and prove with a passkey that
you are there when it matters. One tap covers the next ten minutes. A lost phone is dealt with from
a laptop, and lost passkeys from the machine that runs nixie. A browser left open can cover itself.

A wall screen signs in here too, as a kind of session of its own. Its page is another feature.

## Behaviours

| What v1 does                                                                                        | v2      | Reason for a change                                                                                                        |
| --------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------- |
| Signs a browser in with a code that works once, for 15 minutes                                      | kept    |                                                                                                                            |
| Makes a code from the host or from a signed-in browser                                              | kept    |                                                                                                                            |
| Ends a session after 30 idle days, or when you sign it out                                          | kept    |                                                                                                                            |
| (new)                                                                                               | built   | Signing a browser out also ends the sessions made from its codes. The page that names them before you sign out isn't built |
| (new)                                                                                               | built   | Every session ends after a restore, and you sign in again                                                                  |
| Lists and signs out other browsers from a page                                                      | kept    | The operations exist and have no page yet                                                                                  |
| Lets the host rename or list sessions                                                               | changed | The page does both, and the host keeps only the commands that run the machine                                              |
| Adds the first passkey with a code from the host, a second code after the one that signs in         | changed | One code does both                                                                                                         |
| Adds each later one with a live passkey or a host code, up to 10                                    | kept    |                                                                                                                            |
| Adds one only at an `https` address with a domain name                                              | changed | `http://localhost` works too, so nixie on your own machine can have one                                                    |
| Refuses a passkey at an address other than that of the live ones                                    | kept    | It is why a host code may replace the old ones                                                                             |
| Takes a fresh tap to remove a passkey                                                               | kept    |                                                                                                                            |
| Removes a passkey from the host with no tap                                                         | changed | A new passkey added with a host code can remove the old ones, so the host needs no command for it                          |
| Refuses to remove a passkey that a locked secret still needs                                        | kept    | A host code can still replace them all, because the recovery code opens the lock                                           |
| Opens a ten-minute window after a tap, for that browser alone                                       | kept    |                                                                                                                            |
| Locks a browser by hand, or by itself after 1 minute to 24 hours without touch, pointer or keyboard | kept    |                                                                                                                            |
| Needs a passkey before a browser can lock                                                           | kept    |                                                                                                                            |
| Covers the page at once when you lock it offline, and tells the server later                        | kept    |                                                                                                                            |
| Ends the call when you lock its browser by hand                                                     | kept    | It comes with calls                                                                                                        |
| Covers every tab of a locked browser, and refuses its private requests                              | kept    |                                                                                                                            |
| Lets you end a call from a browser that locked itself                                               | kept    | It comes with calls                                                                                                        |
| Limits how often it records a wrong token                                                           | kept    |                                                                                                                            |
| Removes a signed-out browser's notifications and closes its live views                              | kept    | Nothing you asked for through it is called off                                                                             |
| (new)                                                                                               | open    | Signing a browser out ends the call it carries, whichever browser does it                                                  |
| Makes a sign-in code when it starts with nobody signed in                                           | changed | `nixie enrol-code` prints one when you ask                                                                                 |
| Has read-only tokens, which read the conversation and tasks and nothing else                        | kept    |                                                                                                                            |

## In code

```ts
// The distribution. The devices design has every option.
const signedIn = createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true },
    { name: 'screen', actor: actors.screen, staysWhileOpen: true },
    { name: 'reader', actor: actors.reader },
  ],
  fixedTokens, // from NIXIE_READER_TOKENS
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],
  onSessionEnd: [notifications.handleSessionEnd, screens.handleSessionEnd, calls.handleSessionEnd],
  onLockByHand: [calls.handleLock],
  passkeyHooks: vault.passkeyHooks,
  // …origin and transport
});
```

```ts
// Your page
await act('devices.list', {});
// → [{ sessionID, sessionKind: 'app', deviceName: 'Kitchen laptop', isThisOne: true, lock: 'open',
//      issuedOn: null, lastUsedAtMs }]
await act('devices.rename', { sessionID, deviceName: 'Shed laptop' });
await act('devices.revoke', { sessionID }); // → { ended: ['Shed laptop', 'Kitchen screen'] }
await act('devices.issue-code', { sessionKind: 'screen' });

await act('devices.list-passkeys', {});
// → [{ passkeyID, label, isSynced, allowedBy: 'host-code', lastUsedAtMs, neededFor: ['2 locked secrets'] }]
await act('devices.revoke-passkey', { passkeyID }); // a fresh tap
await act('devices.set-auto-lock', { afterMinutes: 10 }); // a fresh tap
await act('devices.lock', {}); // no tap
```

- Adding a passkey goes through `passkeys.begin` and `finish`, and no operation. The page offers it
  right after you sign in with a code from the host.
- An action that needs a tap answers `needs-tap`. The web client asks for the passkey and sends the
  same press again, so no page has code of its own for this.
- With no passkey, you are told that this needs one, with a link to add it. nixie never asks whether
  you lost one.
- When you remove your other passkeys and have locked secrets, the page asks for the recovery code,
  and says that they stay closed until you type it.
- The list offers no removal for a passkey with something in `neededFor`, and says what needs it.
- The page shows a session that a code made under the one that made it.
- "Lock now" asks first when it would end a call.
- Every message records which browser it came from, by the name it had then.

**You lose your phone on a train.** You open the laptop, see the phone, and sign it out. The page
names the kitchen screen that the phone had signed in, and both end in one commit. The phone's
notifications go in that commit, and its live views close. An approval it had sent but not finished
writes nothing. When nixie was paused, all of this still happens. Pressing twice ends nothing more.
The phone held a synced passkey, so you remove that too, with a tap from the laptop.

## Core designs it uses

- [Devices, passkeys and taps](../core/devices-and-taps.md): sessions, codes, passkeys and the
  window after a tap. This feature adds the page.
- [The browser lock](../core/browser-lock.md): the lock, its deadline and the cover.
- [Web server](../core/web-server.md) and [connections](../core/web-connections.md): what closes
  when a session ends or locks.
- [Rules](../core/rules.md): `tapLevels`, which says what takes a tap.
- [The vault's locks](vault-locks.md): the recovery code, and what needs a passkey.
- [Web client](../core/web-client.md): `needs-tap`, and the same press sent again.
