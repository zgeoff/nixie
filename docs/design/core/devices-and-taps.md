# Devices, passkeys and the browser lock

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)

Today anyone who holds a signed-in browser can give nixie more freedom, such as a rule that always
allows sending mail. With this design, that takes a passkey tap, and one tap covers the next ten
minutes. You can also lock a browser, sign a wall screen in as an actor of its own, and get back in
with a code from the host after you lose every passkey.

The `devices` module owns all of it: sessions, sign-in codes, passkeys, the check of a tap, the
window after a tap, and the lock. The web server calls it and keeps none of it. Sign-in codes,
sessions and signing out are built, and this design extends them.

## Shape

```mermaid
flowchart LR
  page[page] -->|"act"| server[web server]
  server -->|"needs-tap"| page
  page -->|"challenge, then act with the tap"| server
  server -->|"taps.verify"| devices
  devices -->|"presence: tap or window"| server
  server -->|"act with presence"| guard[devices.guard]
  guard -->|"session live, not locked, passkey live"| rules
  rules -->|"tapLevels"| action[the action commits]
  action -->|"settle(true) opens the window"| devices
```

## Behaviours

Each v1 test named here is ported with the behaviour, reworded for v2's names.

| What v1 does                                                                                             | v2      | v1 test to carry across, or the reason for a change                                       |
| -------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------- |
| A code signs one browser in, once, for 15 minutes, typed in any case and without its dash                | kept    | Built                                                                                     |
| A retry of a sign-in gives the same session a new token                                                  | kept    | Built                                                                                     |
| The host, or a signed-in browser, makes a code and chooses what it signs in                              | kept    | `it starts a device session from a code`                                                  |
| nixie logs a code when it starts with nobody signed in                                                   | changed | You ask the host for one, so no code sits in a log                                        |
| A session ends after 30 idle days, or when you sign it out                                               | kept    | `it refuses a session unused for more than 30 days`                                       |
| A screen that only listens counts as used                                                                | kept    | The web server records the use of an open connection                                      |
| Signing another browser out needs no tap                                                                 | kept    | Built                                                                                     |
| A renamed browser puts its new name on the next message, and leaves older ones                           | kept    | `it puts a renamed label on the next message, and leaves the message before it as it was` |
| A refused token is recorded once an hour for each ended session, and once an hour for all unknown tokens | kept    | `it writes one refusal an hour for every token nixie never issued`                        |
| A token listed in the settings reads the conversation and tasks, and nothing else                        | kept    | `it writes no identity row and no refusal for a read-only token`                          |
| The first passkey takes a second code from the host                                                      | changed | The code that signed you in adds it too, so you need one code                             |
| A later passkey takes a live passkey or a host code, up to ten                                           | kept    | `it refuses an 11th live passkey with TOO_MANY_PASSKEYS`                                  |
| A host code is spent as you start to add a passkey                                                       | changed | It is spent when the passkey is stored, so closing the browser's window costs you nothing |
| Every live passkey is on one address                                                                     | kept    | `it refuses another origin while a passkey is live`                                       |
| A passkey needs an `https` address with a domain name                                                    | changed | `http://localhost` works too, for a nixie on your own machine                             |
| The host removes a passkey with no tap                                                                   | changed | Adding one with a host code can end the old ones, so the host needs no command for it     |
| Removing a passkey takes a fresh tap from any live one, itself too                                       | kept    | `it lets a passkey revoke itself and leaves the revoked row in the list`                  |
| A passkey that still opens a locked vault entry can't be removed, even with the vault off                | kept    | The vault records its hold here                                                           |
| A challenge lasts 5 minutes, and one try uses it up, even a failed one                                   | kept    | `it fails once the options lapse after 5 minutes`                                         |
| A tap covers the exact input and session it was asked for                                                | kept    | `it refuses an assertion issued for another action even in an open window`                |
| A tap opens a window of 10 minutes for that session, which a second tap restarts and a use doesn't       | kept    | `it leaves the close time alone when the window covers a check`                           |
| The window opens only after the commit                                                                   | kept    | `it leaves the window shut when the handler fails after a passed assertion`               |
| Locking by hand covers one session and all its tabs, and needs a passkey                                 | kept    | `it refuses private reads on the locked session and leaves another session open`          |
| A browser locks itself after 1 minute to 24 hours without a key, pointer or touch                        | kept    | `it closes a private stream at the idle deadline`                                         |
| A later lock cancels an unlock on its way                                                                | kept    | `it refuses an unlock after a newer manual lock`                                          |
| A call ends when you lock by hand, and goes on after an idle lock                                        | kept    | It comes with calls                                                                       |

## Contracts

### Setting it up

```ts
// The distribution. Each kind of session acts as an actor the installation declares.
const signedIn = createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner }, // the kind a code gives by default
    { name: 'screen', actor: actors.screen },
    { name: 'reader', actor: actors.reader },
  ],
  fixedTokens: [{ sessionKind: 'reader', digest: '9f2c…' }], // read-only tokens, from the settings
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }], // the web server gets the same list
  origin: 'https://nixie.example',
  transport: 'http',
  onSessionEnd: [notifications.handleSessionEnd, screens.handleSessionEnd],
  onLockByHand: [calls.handleLock],
  onPasskeyEnd: [vault.handlePasskeyEnd],
});
const policy = signedIn.guard(rules.policy); // the rules hold tapLevels, and get isPresent from here

// The devices module.
interface DevicesOptions {
  sessionKinds: readonly [SessionKind, ...SessionKind[]];
  fixedTokens?: readonly { sessionKind: string; digest: string }[]; // SHA-256, in hex
  whileLocked?: readonly { operation: string; by: 'idle' | 'any' }[]; // what a locked session may run
  origin: string | null; // null: no passkey can be added, and the page says why
  transport: string; // the one each presence names, or the kernel refuses it on a capability
  onSessionEnd?: readonly WiredPort<[sessionID: string], void>[]; // in the ending write
  onLockByHand?: readonly WiredPort<[sessionID: string], void>[]; // never for an idle lock
  onPasskeyEnd?: readonly WiredPort<[passkeyID: string, how: 'revoked' | 'replaced'], void>[];
  maxPasskeys?: number; // 10
  tapWindowMs?: number; // 10 minutes
  challengeMs?: number; // 5 minutes
  sessionIdleMs?: number; // 30 days
}

interface SessionKind {
  name: string; // also a column of the capabilities table
  actor: Actor; // one for the kind; the session in the cause says which device
}
```

### Checking a request

```ts
// The port the web server takes as `sessions`.
const caller = await signedIn.sessions.check(token);
// → { kind: 'live', sessionID, sessionKind: 'app', lock: 'open' }

await signedIn.waitForClose(sessionID, signal); // → 'locked' | 'ended'; closes an idle feed on time
await signedIn.recordInput(sessionID, 3); // → { locksAtMs } or null when that lock isn't current

type CheckedSession =
  | {
      kind: 'live';
      sessionID: string | null; // null for a fixed token
      sessionKind: string;
      lock: 'open' | 'by-user' | 'idle';
    }
  | { kind: 'refused'; sessionID: string | null } // the ended session, or null for an unknown token
  | { kind: 'stopped' } // nixie is stopping: the client keeps its session and tries again
  | { kind: 'failed'; reason: string };

recordRefusedToken: (sessionID: string | null) => Promise<void>; // writes at most once an hour for each

// Ports for features.
isSessionLive: WiredReadPort<[sessionID: string], boolean>;
hasLock: WiredReadPort<[sessionID: string], boolean>; // locked now, or locks by itself
readDeviceName: WiredReadPort<[sessionID: string], string | null>; // built
```

### Taking a tap

```ts
// The web server, for one act. A refusal with needs: 'presence' reaches the page as needs-tap.
const asked = await signedIn.taps.ask({ sessionID, purpose });
// → { kind: 'asked', options: { challenge, rpID, timeoutMs } } or { kind: 'no-passkey' }

const tap = await signedIn.taps.verify({ sessionID, purpose, evidence });
// → { kind: 'tapped', presence, settle } or { kind: 'refused', why: 'lapsed' }

const result = await you.actByName(operation, input, { presence: tap.presence });

await tap.settle(isNewAndDone(result)); // true opens the window

type TapPurpose =
  | { kind: 'act'; operation: string; inputDigest: string }
  | { kind: 'unlock'; lockNumber: number }
  | { kind: 'add-passkey' };

interface Taps {
  ask: (asked: { sessionID: string; purpose: TapPurpose }) => Promise<Asked>;
  verify: (given: {
    sessionID: string;
    purpose: TapPurpose;
    evidence: unknown;
  }) => Promise<Verified>;
  readWindow: (sessionID: string) => Promise<Presence | null>; // for an act that brings no tap
}

type Verified =
  | { kind: 'tapped'; presence: Presence; settle: (isDone: boolean) => Promise<void> }
  | {
      kind: 'refused';
      why: 'malformed' | 'unknown-challenge' | 'lapsed' | 'other-purpose' | 'no-proof';
    };

// What a presence carries. The kernel stores it with the action and never reads it.
type TapEvidence = { kind: 'tap' | 'window'; passkeyID: string };

// What the rules ask. 'recent' takes a tap or the window, and 'fresh' a tap alone.
isPresent: (presence: Presence, level: 'recent' | 'fresh') => boolean;
```

The distribution's `tapLevels` says what takes a tap, and the [rules](./rules.md) apply it. Its rows
for this module are `'none'` for `devices.issue-code`, and `'fresh'` for `devices.revoke-passkey`
and `devices.set-auto-lock`.

### Passkeys

```ts
const by = { kind: 'sign-in-code' };
const begun = await signedIn.passkeys.begin({ sessionID, by, endsOthers: false });
// → { kind: 'begun', options } or { kind: 'refused', why: 'too-many' }

const added = await signedIn.passkeys.finish({ sessionID, clientActionID, response, label });
// → { kind: 'added', passkeyID, ended: [] } or { kind: 'refused', why: 'code-used' }

await act('devices.list-passkeys', {});
// → [{ passkeyID, label, isSynced, addedAtMs, lastUsedAtMs, endedAtMs: null, heldFor: ['2 locked entries'] }]
await act('devices.revoke-passkey', { passkeyID }); // → { endedAtMs } or refused { kind: 'held', heldFor }

type AllowedBy =
  | { kind: 'sign-in-code' } // the host code that signed this session in, while it lasts
  | { kind: 'host-code'; code: string }
  | { kind: 'tap'; evidence: unknown }; // purpose 'add-passkey'

interface Passkeys {
  begin: (asked: { sessionID: string; by: AllowedBy; endsOthers: boolean }) => Promise<Begun>;
  finish: (given: FinishPasskey) => Promise<Added>;

  // A feature says that a passkey still opens something, in its own write. The hold outlives the
  // feature, so a distribution that has left it out still refuses to end the passkey.
  hold: WiredPort<[held: { passkeyID: string; holder: string; why: string }], void>;
  release: WiredPort<[held: { passkeyID: string; holder: string }], void>;
}

type PasskeyRefusal =
  | 'no-origin' // the address can't hold a passkey
  | 'other-origin' // live passkeys are on another address: endsOthers is the way on
  | 'too-many' // the same
  | 'bad-code'
  | 'code-used'
  | 'no-proof'
  | 'lapsed'
  | 'session-changed'; // it ended or was locked since begin
```

### The lock

```ts
await act('devices.read-lock', {}); // → { isLocked, lockNumber, afterMinutes: 10, locksAtMs, nowMs }
await act('devices.lock', {}); // → done, or refused { kind: 'no-passkey' }
await act('devices.set-auto-lock', { afterMinutes: 10 }); // 1 to 1440, or null to turn it off
await signedIn.unlock({ sessionID, lockNumber, evidence }); // → { kind: 'open', lock } or refused
```

### What is stored

```ts
// Added to the events of devices. Every reader accepts a stored event without the new fields.
type NewDeviceEvents = {
  'devices.code-issued': { /* …existing fields */ sessionKind?: string; issuedOn?: string }; // issuedOn: the session
  'devices.enrolled': { /* …existing fields */ sessionKind?: string }; // absent reads as the first kind
  'devices.renamed': { deviceName: string };
  'devices.token-refused': Record<string, never>; // on the session, or on one subject for unknown tokens
  'devices.passkey-added': {
    credentialID: string;
    publicKey: string;
    counter: number;
    origin: string;
    label: string;
    isSynced: boolean;
    allowedBy: { kind: 'host-code'; codeID: string } | { kind: 'passkey'; passkeyID: string };
  };
  'devices.passkey-used': { counter: number };
  'devices.passkey-ended': { how: 'revoked' | 'replaced'; by: string };
  'devices.passkey-held': { holder: string; why: string };
  'devices.passkey-released': { holder: string };
  'devices.locked': Record<string, never>; // by hand; an idle lock writes nothing
  'devices.unlocked': { passkeyID: string };
  'devices.auto-lock-set': { afterMinutes: number | null };
  'devices.input-seen': { atMs: number }; // at most once a minute
};
```

## Constraints

Sessions:

- Each kind of session acts as its own actor, so what a screen does never reads as your word.
- A code made in a browser dies with that browser's session, in the same write. It never adds a
  passkey.
- A session of any kind but the first can't make a code.
- Every end of a session runs `onSessionEnd` in its write: signing out, being signed out by another
  browser, and lapsing. A worker ends lapsed sessions once an hour.
- An unknown or ended token is refused at once, and a check alone writes nothing but a use or a
  refusal, each at most once an hour.
- A fixed token holds only its kind's column of the capabilities table, has no session and can't
  tap. Taking its digest out of the settings ends it at the next start.

Taps:

- `verify` needs user verification, the stored origin and its host name, a live passkey, and a
  counter that grows unless both counters are zero. It stores the counter in a write of its own
  before the action starts.
- A challenge fits one session, one purpose and one input. Another session's try leaves it alone.
- An invalid tap refuses the act, even while a window is open.
- An answer to a card names the card's version, so a tap covers the card as you saw it. When the
  card changed, nixie shows the new one and opens no window.
- The window opens only after a new commit that did what was asked. A stored result, and a stale,
  closed or held answer, open none.
- Before a window opens, the session and the passkey are still live and the lock number is the one
  from the tap.
- A window ends with its session, its passkey, any change of the lock, and a restart. Unlocking and
  setting the lock open none.
- The guard refuses a new action when its session has ended or is locked, and a tap or an answer
  whose passkey has ended. It reads both in the write that commits the action.
- The guard leaves an attempt of an action already approved alone, so revoking a passkey stops no
  send on its way.
- Nothing of the input of a challenge is stored, logged or put in an error.

Passkeys:

- `begin` checks the address first, then the limit, then what allows it. `finish` checks all of it
  again in the write that stores the passkey, and claims the code there.
- One host code adds one passkey, whether you typed it or signed in with it.
- `endsOthers` works only with a host code. It ends every other passkey in the same write, held ones
  too, and a held one keeps its holds.
- `devices.revoke-passkey` refuses a held passkey and says what needs it.
- All passkeys share one random user handle. The options ask for a discoverable credential, user
  verification and no attestation.

The lock:

- An idle lock falls when the time passes, with no write, so a crash can't miss it.
- Input that names an older lock, or that comes after the deadline, changes nothing.
- A restart may lock up to one minute early and never late.
- A locked session can read its lock, unlock, sign out, and run what `whileLocked` lists. Nothing
  else answers it: no read, list, upload, file, challenge for an action, or stream.
- The page covers itself, clears what it has read and its title, and shows and sends no unsent
  message until it is open. An offline tab covers itself and sends the lock when it is back.
- Health checks never depend on a lock.

### When something arrives in the middle

|                                 | Signing in or adding a passkey                                                                                                           | A tap and its action                                                                                                                                               | The lock                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| You forget something            | No operation forgets a live session or passkey. Forgetting an ended one erases its name                                                  | A tap holds no words                                                                                                                                               | Nothing to erase                                                          |
| nixie is paused                 | Works                                                                                                                                    | Your own action runs. An approval waits with its tap, opens no window, and is judged again without a new tap. If the passkey ended meanwhile, the card opens again | Works                                                                     |
| A crash or a restart            | The options are gone, and the code is unspent. Start again                                                                               | The challenge and the window are gone. A committed action answers its stored result                                                                                | It stays locked                                                           |
| The authenticator never answers | The options lapse after 5 minutes                                                                                                        | The card stays, and the next press goes straight to the passkey                                                                                                    | It stays locked, and you can sign out                                     |
| The same request twice          | `finish` answers the first result for the same `clientActionID` and input                                                                | The stored result, with the second tap unused                                                                                                                      | The second unlock names an old lock number, and answers the lock as it is |
| An older store                  | A session or code with no kind is the first kind                                                                                         | Nothing kept                                                                                                                                                       | No lock is set                                                            |
| A restore                       | Every session and code in the copy ends before nixie listens, and you sign in with a host code. Passkeys return as they were in the copy | Approvals in the copy are asked again                                                                                                                              | Ends with its session                                                     |

## Getting back in

1. On the computer that runs nixie, ask for a sign-in code.
2. Sign in with it. nixie offers to add a passkey.
3. Tick "Remove my other passkeys" and add one. nixie asks for this itself when its address changed
   or ten passkeys are live.
4. Press Approve again on the card that was waiting.

When a browser is locked and its passkey is gone, press "Sign out" on the cover first. Until you do
this, somebody with a stolen session can read what that session reads. They can't widen a rule, add
a passkey or open a locked secret.

## Decisions

- **A tap proves that you are there, and the kernel never reads it.**
  [0066](../../decisions/0066-presence-is-opaque-evidence.md)
- **The first passkey needs a code from the host, up to ten can be live, and the host is the only
  way back when all are lost.** Nothing that answers the network can replace your passkeys.
- **One tap covers ten minutes.**
- **A screen's tap is the screen's own act.** Anybody in the room can touch it.
- **SimpleWebAuthn checks the signatures.**

## Designer's calls and assumptions

- **One host code does the whole setup.** Only a person at the host can print one. v1's second code
  protects a session stolen in its first 15 minutes, and costs every new user a step.
- **A sign-in code for another browser takes no tap,** as in v1. Asking for one once you have a
  passkey would stop a stolen session from making a second one. It is one row of `tapLevels`.
- **Devices checks the tap, and not the web server.** Passkeys, challenges, the window and the lock
  end together, so one owner keeps them in step. The library reaches nothing outside, so a module
  may use it.
- **The window counts for an action that widens access.** Record 0066 asks for a fresh tap there, so
  building this changes the record. A tap for each rule you change would teach you to tap unread.
- **The guard refuses a locked session as the web server does.** The server stops a new request, and
  the guard stops one that was on its way when the lock fell.
- **One actor for each kind of session.** An actor for each screen would need actors made while
  nixie runs, and the session in the cause already tells screens apart.
- **The vault records holds and is never asked.** A port that refuses would be gone in a
  distribution that leaves the vault out, and a passkey that opens a locked entry could then be
  removed.
- **`endsOthers` ends a held passkey too.** Refusing would lock out a user who lost it. The entries
  it opened stay locked until the vault's recovery code opens them.
- **A restore ends every session.** Otherwise a phone you signed out after the copy was made would
  be signed in again, and nobody would notice. Keeping them would save one sign-in.
- **Assumes a phone, Safari and Firefox behave as Chrome does.** A software passkey in Chrome added
  itself and tapped at `http://localhost`, and was refused at `127.0.0.1`. Before the piece is done,
  the builder tries each by hand. When a browser loses the press that opens the passkey sheet, the
  button keeps its state and the next press opens it.

## Accepted risks

- **A stolen session can use an open window** for what is left of its ten minutes. You see each
  action in activity, and signing that browser out ends it.
- **A stolen session can send input and put off the idle lock.** Signing it out ends it.
- **A disconnected tab follows the last deadline it knew.** Another tab can be locked before it.
- **Unsent messages stay in the browser's own storage while it is locked.** Somebody who can read
  that storage can read them.
- **Passkeys you removed after a copy was made come back with a restore.** The page lists them, and
  using one still needs a session signed in from the host.

## Builder decides

- The tables, and how the memory of challenges and windows is kept.
- How the page remembers that a button needs a tap.
- The wording of refusals, starting from v1's.
- How often a page sends its input, at most every 10 seconds.

## Out of scope

- The routes, cookies and streams themselves, which the [web server](./web-server.md) owns.
- The key that a tap derives and the locked values it opens, which [secrets](./secrets.md) owns.
- The vault's lock key, its copy for each passkey and its recovery code, which come with the
  [vault](../features/vault.md).
- The pages, which [signed-in browsers and passkeys](../features/devices.md) sketches.
