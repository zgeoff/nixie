# Signed-in browsers and passkeys

You see every browser that is signed in, sign one out from any other, and prove with a passkey that
you are there when it matters. One tap covers the next ten minutes. A lost phone is dealt with from
a laptop, and lost passkeys from the machine that runs nixie. A browser left open can cover itself.

A wall screen signs in here too, as a kind of session of its own. Its page is another feature.

## Behaviours

| What v1 does                                                                                        | v2      | Reason for a change                                                                               |
| --------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------- |
| Signs a browser in with a code that works once, for 15 minutes                                      | kept    |                                                                                                   |
| Makes a code from the host or from a signed-in browser                                              | kept    |                                                                                                   |
| Ends a session after 30 idle days, or when you sign it out                                          | kept    |                                                                                                   |
| Lists and signs out other browsers from a page                                                      | kept    | The operations exist and have no page yet                                                         |
| Lets the host rename or list sessions                                                               | changed | The page does both, and the host keeps only the commands that run the machine                     |
| Adds the first passkey with a code from the host, a second code after the one that signs in         | changed | One code does both                                                                                |
| Adds each later one with a live passkey or a host code, up to 10                                    | kept    |                                                                                                   |
| Adds one only at an `https` address with a domain name                                              | changed | `http://localhost` works too, so nixie on your own machine can have one                           |
| Refuses a passkey at an address other than that of the live ones                                    | kept    | It is why a host code may replace the old ones                                                    |
| Takes a fresh tap to remove a passkey                                                               | kept    |                                                                                                   |
| Removes a passkey from the host with no tap                                                         | changed | A new passkey added with a host code can remove the old ones, so the host needs no command for it |
| Refuses to remove a passkey that a locked secret still needs                                        | kept    | Comes with the vault, and holds even when the vault is turned off                                 |
| Opens a ten-minute window after a tap, for that browser alone                                       | kept    |                                                                                                   |
| Locks a browser by hand, or by itself after 1 minute to 24 hours without touch, pointer or keyboard | kept    |                                                                                                   |
| Needs a passkey before a browser can lock                                                           | kept    |                                                                                                   |
| Covers the page at once when you lock it offline, and tells the server later                        | kept    |                                                                                                   |
| Ends the call when you lock its browser by hand                                                     | kept    | It comes with calls                                                                               |
| Covers every tab of a locked browser, and refuses its private requests                              | kept    |                                                                                                   |
| Lets you end a call from a browser that locked itself                                               | kept    | It comes with calls                                                                               |
| Limits how often it records a wrong token                                                           | kept    |                                                                                                   |
| Removes a signed-out browser's notifications and closes its live views                              | kept    | Nothing you asked for through it is called off                                                    |
| Ends its call only when it signs itself out                                                         | changed | The call ends too when another browser signs it out                                               |
| Prints a sign-in code in the log when it starts with nobody signed in                               | changed | A log is no place for a code, so `nixie enrol-code` prints it                                     |
| Has read-only tokens, which read the conversation and tasks and nothing else                        | kept    |                                                                                                   |

## In code

```ts
// the distribution
const signedIn = createDevices({
  // NEW: devices() takes no options today
  sessionKinds: ['app', 'screen'], // NEW
  onSessionEnd: [pushes.handleSessionEnd, screens.handleSessionEnd], // NEW: each runs in the ending write
  onLockedByHand: [calls.handleLockedByHand], // NEW: never for a lock that came by itself
  passkeyGuards: [vault.passkeyGuard], // NEW: refuses a removal, or releases in the same write
  maxPasskeys: 10,
});
```

```ts
// the page. Only list, revoke and sign-out exist today. The rest is NEW
await act('devices.list', {});
// → [{ sessionID, kind: 'app', deviceName: 'Kitchen laptop', isThisOne: true, lastUsedAtMs, isLocked: false }]
await act('devices.rename', { sessionID, deviceName: 'Shed laptop' });
await act('devices.revoke', { sessionID });
await act('devices.list-passkeys', {});
await act('devices.revoke-passkey', { passkeyID }); // always a fresh tap
await act('devices.set-lock', { afterMinutes: 10 }); // a fresh tap
await act('devices.lock', {}); // no tap
```

```ts
// NEW: stored by devices, beside sessions and codes.
type PasskeyEvents = {
  'devices.passkey-added': {
    credentialID: string;
    publicKey: string;
    origin: string;
    allowedBy: { kind: 'host-code' | 'passkey'; id: string };
    replaces: readonly string[]; // the passkeys that this one removed, in the same write
  };
  'devices.passkey-used': { counter: number };
  'devices.passkey-revoked': { by: string };
  'devices.locked': { generation: number; by: 'you' | 'idle' };
  'devices.unlocked': { generation: number };
};
```

- An action that needs a tap answers `needs-tap`. The page asks for the passkey and acts again. No
  page has code of its own for this.
- With no passkey, you are told that this needs one, with a link to add it. nixie never asks whether
  you lost one.
- A new passkey that replaces the old ones asks the same guards. When a locked secret can no longer
  be opened by any passkey, the page says which one before you go on.
- Changing the lock closes the ten-minute window.
- A lock raises `generation`. A tap to unlock names the generation it saw, so a later lock wins.
- A locked browser can read its lock, unlock, and sign out. The server refuses the rest, closes its
  live connections, and refuses an action of that browser that was on its way.
- Unsent messages in a locked browser are neither shown nor sent.
- Every message records which browser it came from.

## Needs from the core

- **Web server:** a challenge bound to the session, the operation and the input, checked before the
  action starts, and a window kept for each session.
- **Web server:** an ordered end of a session: the write that ends it, then its live connections.
- **Web server:** a second kind of credential, for reading a fixed list of operations.
- **Kernel:** nothing new for a tap. It carries the proof to the rules already.
- **Rules:** the distribution lists what takes a tap, a fresh tap or nothing.
- **Devices is a core package here.** The web server can't check a session without it, and a
  distribution with no web app leaves it out.
