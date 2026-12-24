# Devices, passkeys and taps

- **Decision records:** [0059](../../decisions/0059-the-rules-are-the-consent.md),
  [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)
- **Read with:** [the browser lock](browser-lock.md), the rest of the same service

Giving nixie more freedom, such as a rule that always allows sending mail, takes a passkey tap,
because otherwise anyone who holds a signed-in browser could do it. One tap covers the next ten
minutes. You can also lock a browser, sign a wall screen in as an actor of its own, and get back in
with a code from the host after you lose every passkey.

Devices is a core service, like files. It owns sessions, sign-in codes, passkeys, the check of a
tap, the window after a tap, and the lock. The web server calls it and keeps none of it. All of it
is built.

## Shape

```mermaid
flowchart LR
  page[page] -->|"act"| server[web server]
  server -->|"needs-tap"| page
  page -->|"challenge, then the same act with the tap"| server
  server -->|"taps.verify"| devices
  devices -->|"presence: tap or window"| server
  server -->|"act with presence"| guard[devices.guard]
  guard -->|"session live and open, passkey live"| rules
  rules -->|"tapLevels"| action[the action commits]
  action -->|"settle(true) opens the window"| devices
```

## Behaviours

| What v1 does                                                                                             | v2          | v1 test to carry across, or the reason for a change                                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------- |
| A code signs one browser in, once, for 15 minutes, typed in any case and without its dash                | kept, built | v2 has its tests                                                                                                                 |
| The host, or a signed-in browser, makes a code and chooses what it signs in                              | kept        | `it starts a device session from a code`                                                                                         |
| Makes a code at the start when nobody is signed in                                                       | changed     | You ask the host for one                                                                                                         |
| A session ends after 30 idle days, or when you sign it out                                               | kept        | `it refuses a session unused for more than 30 days`                                                                              |
| Only a screen stays signed in because something is open                                                  | kept        | `it leaves the last seen time of a full session alone while its page and device streams are open`                                |
| Signs one browser out at a time                                                                          | changed     | Signing a browser out also ends each session made from its codes                                                                 |
| A renamed browser puts its new name on the next message, and leaves older ones                           | kept        | `it puts a renamed label on the next message, and leaves the message before it as it was`                                        |
| A refused token is recorded once an hour for each ended session, and once an hour for all unknown tokens | kept        | `it writes one refusal an hour for every token nixie never issued`                                                               |
| A token listed in the settings reads the conversation and tasks, and nothing else                        | kept        | `it writes no identity row and no refusal for a read-only token`                                                                 |
| The first passkey takes a second code from the host                                                      | changed     | The code that signed you in adds it too, so you need one code                                                                    |
| A later passkey takes a live passkey or a host code, up to ten                                           | kept        | `#passkeys.registrationOptions refuses an 11th live passkey with TOO_MANY_PASSKEYS`                                              |
| A host code is spent as you start to add a passkey                                                       | changed     | It is spent when the passkey is stored, so closing the browser's window costs you nothing                                        |
| One authenticator holds one passkey                                                                      | kept        | `#passkeys.registrationOptions lists each live passkey in excludeCredentials`                                                    |
| The list says how each passkey was allowed, and an unnamed one takes its browser's name                  | kept        | `#passkeys.register labels a passkey with the session label when none is given, and lists a single-device passkey as not synced` |
| Every live passkey is on one address                                                                     | kept        | `#passkeys.registrationOptions refuses another origin while a passkey is live`                                                   |
| A passkey needs an `https` address with a domain name                                                    | changed     | `http://localhost` works too, for a nixie on your own machine                                                                    |
| The host removes a passkey with no tap                                                                   | changed     | Adding one with a host code can end the old ones, so the host needs no command for it                                            |
| Removing a passkey takes a fresh tap from any live one, itself too                                       | kept        | `#passkeys.revoke lets a passkey revoke itself and leaves the revoked row in the list`                                           |
| A passkey that locked secrets still need can't be removed                                                | kept, built | `it refuses to remove a passkey that something needs, says what, and ends nothing`                                               |
| A challenge lasts 5 minutes, and one try uses it up, even a failed one                                   | kept        | `#passkeys.register fails once the options lapse after 5 minutes`                                                                |
| A tap covers the exact input and session it was asked for                                                | kept        | `#checkPasskey refuses an assertion issued for another action even in an open window`                                            |
| A tap opens a window of 10 minutes for that session, which a second tap restarts and a use doesn't       | kept        | `#checkPasskey leaves the close time alone when the window covers a check`                                                       |
| The window opens only after the commit                                                                   | kept        | `#runApprovalAnswer leaves the window shut when the handler fails after a passed assertion`                                      |

## Contracts

### Setting it up

```ts
// The distribution. Each kind of session acts as an actor the installation declares.
const signedIn = createDevices({
  sessionKinds: [
    { name: 'app', actor: actors.owner, hasFeed: true }, // the kind a code gives by default
    { name: 'screen', actor: actors.screen, staysWhileOpen: true },
    { name: 'reader', actor: actors.reader },
  ],
  fixedTokens: [{ sessionKind: 'reader', digest: '9f2c…' }], // from NIXIE_READER_TOKENS
  whileLocked: [{ operation: 'calls.hang-up', by: 'idle' }],
  origin: 'https://nixie.example', // http://localhost:<port> when the settings name none
  transport: 'http',
  onSessionEnd: [notifications.handleSessionEnd, screens.handleSessionEnd],
  onLockByHand: [calls.handleLock],
  passkeyHooks: vault.passkeyHooks,
});
const services = [signedIn /* …the rest */];
const policy = signedIn.guard(rules.policy); // the rules hold tapLevels, and get isPresent from here
```

```ts
// The devices module. A Service: its owner holds the operations.
interface DevicesOptions {
  sessionKinds: readonly [SessionKind, ...SessionKind[]];
  fixedTokens?: readonly { sessionKind: string; digest: string }[]; // SHA-256, in hex
  whileLocked?: readonly { operation: string; by: 'idle' | 'any' }[]; // what a locked session may run
  origin: string | null; // null for a nixie that serves no browser, where nobody can tap
  transport: string; // the one each presence names, as the capability of the web server does
  // Each of these runs in devices' own write, and gets it first.
  onSessionEnd?: readonly WiredPort<[sessionID: string, how: SessionEnd], void>[];
  onLockByHand?: readonly WiredPort<[sessionID: string], void>[]; // never for an idle lock
  // For whatever only a passkey opens, such as the vault's locks. Left out, nothing needs a passkey,
  // and createDevices gives neither isPasskeyLive nor hasPasskeyEnded.
  passkeyHooks?: PasskeyHooks;
}

// All three come together, because a lock would fail unseen without one. The first two run in the
// write that adds or ends the passkey.
interface PasskeyHooks {
  onAdded: WiredPort<[added: AddedPasskey], void>; // vault-locks.md has its shape
  onEnd: WiredPort<[passkeyID: string], void>;
  readNeeds: WiredReadPort<[passkeyID: string], readonly string[]>; // ['2 locked secrets']
}

type SessionEnd = 'signed-out' | 'lapsed' | 'restored';

interface SessionKind {
  name: string; // the distribution gives each kind a column of its capabilities table
  // One for the kind; the session in the cause says which device. A start adds a missing actor to
  // the store.
  actor: Actor;
  hasFeed?: true; // the first kind alone
  staysWhileOpen?: true; // an open connection counts as use
}
```

### Checking a request

```ts
// Each opens a write of its own, so never call one inside a transaction.
const caller = await signedIn.sessions.check(token, { for: 'call' });
// → { kind: 'live', sessionID, sessionKind: 'app', lock: 'open' }
// for: 'open' rechecks a feed or connection, or checks a live.show. The check counts as use only
// for a kind that staysWhileOpen
await signedIn.recordRefusedToken(sessionID); // null for an unknown token

type CheckedSession =
  | {
      kind: 'live';
      sessionID: string | null; // null for a fixed token
      sessionKind: string;
      lock: LockedBy; // 'open' | 'by-user' | 'idle'
    }
  | { kind: 'refused'; sessionID: string | null } // the ended session, or null for an unknown token
  | { kind: 'stopped' } // before the start and after the stop: the client keeps its session
  | { kind: 'failed'; step: 'read-session' | 'record-use'; error: unknown };

await signedIn.waitForClose({ sessionID, until: 'ended', signal }); // → 'ended'. A stop rejects it
await signedIn.sessions.readDeviceName(sessionID); // → string or null
await signedIn.sessions.checkCode(code); // → 'open' | 'closed' | 'stopped'. 'open' until it lapses
signedIn.sessionKinds; // as declared, the first kind first

// These run in the caller's transaction.
isSessionLive: WiredReadPort<[sessionID: string], boolean>;
// The next two are in its type only with passkeyHooks, so whatever needs them hears of each passkey.
isPasskeyLive: WiredReadPort<[passkeyID: string], boolean>;
hasPasskeyEnded: WiredReadPort<[passkeyID: string], boolean>; // no for one that nixie holds no record of
isSessionOpen: WiredReadPort<[sessionID: string], boolean>; // live, and not locked now
hasLock: WiredReadPort<[sessionID: string], boolean>; // locked now, or locks by itself
readDeviceName: WiredReadPort<[sessionID: string], string | null>; // built
```

### Taking a tap

```ts
// The web server, for one act.
const asked = await signedIn.taps.ask({ sessionID, purpose, salt });
// → { kind: 'asked', options, passkeys: [{ passkeyID, credentialID }] } or { kind: 'no-passkey' }
// salt: from the vault, for the key that a passkey derives. Devices never sees that key
// passkeys: for a page that offers only the passkeys with a copy of the lock's key

const tap = await signedIn.taps.verify({ sessionID, purpose, evidence });
// → { kind: 'tapped', passkeyID, presence, settle } or { kind: 'refused', why: 'lapsed' }

const result = await you.actByName(operation, input, { presence: tap.presence });

await tap.settle(isNewAndDone(foundBefore, result)); // true opens the window

await signedIn.taps.readWindow(sessionID); // → Presence or null, for an act that brings no tap
await signedIn.taps.readHasPasskey(); // → whether a live passkey belongs to this address

type TapPurpose =
  | { kind: 'act'; operation: string; inputDigest: string }
  | { kind: 'unlock'; lockNumber: number }
  | { kind: 'add-passkey' };

type TapRefusal = 'malformed' | 'unknown-challenge' | 'lapsed' | 'other-purpose' | 'no-proof';

// What a presence carries. The kernel stores it with the action and never reads it.
type TapEvidence =
  | { kind: 'tap'; passkeyID: string; lockNumber: number }
  | { kind: 'window'; passkeyID: string; lockNumber: number; untilMs: number };

// What the rules ask. 'recent' takes a tap or the window, and 'fresh' a tap alone.
isPresent: (presence: Presence, level: 'recent' | 'fresh') => boolean; // compares no digest and no time
```

The distribution's `tapLevels` says what takes a tap, and the [rules](./rules.md) apply it. For this
module it holds `'none'` for `devices.issue-code`, and `'fresh'` for `devices.revoke-passkey` and
`devices.set-auto-lock`. With a null `origin`, the distribution sets `'none'` for the whole table,
so an install writes its starter rules with no tap.

### Passkeys

```ts
const by = { kind: 'sign-in-code' };
const begun = await passkeys.begin({ sessionID, by, endsOthers: false, salt });
// → { kind: 'begun', options } or { kind: 'refused', why: 'too-many' }

const added = await passkeys.finish({ sessionID, clientActionID, response, label, lockCopy });
// → { kind: 'added', passkeyID, ended: ['Potting shed'] } or { kind: 'refused', why: 'code-used' }
// ended: the name of each passkey that this one replaced. finish can refuse as begin does
// lockCopy: made in the browser when the tap in `by` came from a passkey that holds one, else null

await act('devices.list-passkeys', {});
// → [{ passkeyID, label, isSynced, allowedBy: 'host-code', addedAtMs, lastUsedAtMs, endedAtMs: null,
//      neededFor: ['2 locked secrets'] }]
await act('devices.revoke-passkey', { passkeyID }); // → { endedAtMs } or refused { kind: 'needed', neededFor }

type AllowedBy =
  | { kind: 'sign-in-code' } // the host code that signed this session in, while it lasts
  | { kind: 'host-code'; code: string }
  | { kind: 'tap'; evidence: unknown }; // purpose 'add-passkey'

// 'bad-address': a passkey needs a host name, and this address has none
// 'other-address' and 'too-many': endsOthers is the way on
// 'session-changed': it ended or was locked since begin
type PasskeyRefusal = 'bad-address' | 'other-address' | 'too-many' | SetUpRefusal;
type SetUpRefusal = 'bad-code' | 'code-used' | 'no-proof' | 'lapsed' | 'session-changed';
```

### Sessions and codes

```ts
'devices.issue-code'; // { clientActionID, sessionKind?: 'app' }
// …or refused { kind: 'wrong-session' }
'devices.issue-operator-code'; // { sessionKind?: 'app' }, for the host
'devices.rename'; // { sessionID, deviceName } → null, or refused { kind: 'not-found' }
'devices.list'; // each gains sessionKind, isThisOne, lock, and issuedOn: the session whose code made it
'devices.revoke'; // { sessionID } → { ended: ['laptop', 'kitchen screen'] }
// …with null for a name nixie can't read, or refused { kind: 'not-found' }. It no longer takes a
// clientActionID.
'devices.sign-out'; // {} → the same as revoke, for the session that asks
'devices.sign-out-all'; // {} → { ended: number }. The host's column alone
```

### What is stored

```ts
// Added to the events of devices. Every reader accepts a stored event without the new fields.
type NewDeviceEvents = {
  'devices.code-issued': { /* …existing fields */ sessionKind?: string; issuedOn?: string }; // issuedOn: the session
  'devices.enrolled': { /* …existing fields */ sessionKind?: string; issuedOn?: string };
  'devices.code-ended': Record<string, never>; // on the code, when its maker or a restore ends it
  'devices.revoked': { how?: SessionEnd }; // absent in an older event, which was always a sign-out
  'devices.renamed': { deviceName: string };
  'devices.token-refused': Record<string, never>; // on the session, or on 'devices.unknown-token'
  'devices.passkey-added': {
    credentialID: string;
    publicKey: string;
    counter: number;
    origin: string;
    label: string;
    isSynced: boolean;
    actionDigest: string; // of the clientActionID, so a repeat of finish answers the same
    allowedBy: { kind: 'host-code'; codeID: string } | { kind: 'passkey'; passkeyID: string };
  };
  'devices.passkey-used': { counter: number };
  'devices.passkey-ended': { how: 'revoked' | 'replaced'; by: string };
};
```

## Constraints

Sessions:

- Before the start and after the stop, a check answers `stopped`, and any other call throws.
- Each kind of session acts as its own actor, so what a screen does never reads as your word.
- A code made in a browser dies with that browser's session, in the same write. It never adds a
  passkey, and only a session of the first kind can make one.
- Two browsers that send `devices.issue-code` the same ID get two codes.
- Signing a browser out, there or from another one, also ends every session made from its codes, and
  from theirs. The page names them first. A session that lapses ends no other.
- Every end of a session runs `onSessionEnd` in its write, and says how it ended. A worker ends
  lapsed ones hourly, as `lapsed`. `devices.sign-out-all` ends them as `restored`.
- `devices.sign-out-all` ends every live session and every code, whoever made it and whether or not
  it reads as unused, in one write. After a restore, the start runs it through `endRestoredSessions`
  before the server answers anything but health, and stops when it fails.
- Sessions, codes and passkeys are `neverForgotten`, so a forget of one is refused and names the
  action that ends it.
- An unknown or ended token is refused at once, and a check alone writes nothing but a use or a
  refusal, each at most once an hour.
- A fixed token holds only its kind's column of the capabilities table, has no session and can't
  tap. A kind named in `fixedTokens` is never signed in by a code. Taking its digest out of the
  settings ends it at the next start.

Taps:

- `verify` needs user verification, the stored origin and its host name, a live passkey, and a
  counter that grows unless both counters are zero. It stores the counter in a write of its own
  before the action starts.
- A challenge fits one session, one purpose and one input. Another session's try leaves it alone.
- An answer to a card names the card's version, so a tap covers the card as you saw it.
- The window opens only when the web server's `isNewAndDone` says that the act newly did what was
  asked. Before it opens, the session and the passkey are still live and the lock number is the one
  from the tap.
- A window ends with its session, its passkey, any change of the lock, and a restart. It is read
  against the lock as it stands, so an idle lock that nobody noticed ends it. Unlocking and setting
  the lock open none.
- The guard reads the session in the cause, in the write that commits. It refuses a new action, and
  an answer to a card, when that session has ended, or is locked and `canRunLocked` is false. It
  takes away a tap or a window whose passkey has ended, one whose `lockNumber` no longer holds, and
  a window past its `untilMs`. The rules then see no tap, and ask for one if the action takes one.
- The write that keeps a held answer makes the same checks, so an answer from a locked or ended
  session, or an ended window, is never held. Once an answer is held, its window is judged at the
  time you answered, and its passkey when the work goes on. If the passkey has ended, the card opens
  again.
- The guard always allows `devices.sign-out-all` from an actor that signs in with no device, such as
  the host, whatever the rules say. After a restore the start needs it before anyone can answer a
  card, and a store from an older release has no rule for it.
- The guard leaves an attempt of an action already approved alone, so revoking a passkey stops no
  send on its way.
- Nothing of the input of a challenge is stored, logged or put in an error.

Passkeys:

- `begin` checks the address first, then the limit, then what allows it. `finish` looks its
  `clientActionID` up first. When it is new, it checks everything again in the write that stores the
  passkey, and claims the code there.
- One host code adds one passkey, whether you typed it or signed in with it.
- The options name each live passkey as excluded. With `endsOthers` they name none, because those
  passkeys end in the same write.
- `endsOthers` works only with a host code. Locked secrets then stay closed until you type the
  recovery code, which gives the new passkey a copy of the lock's key.
- An added passkey names the passkey whose tap allowed it, or null for a code. The vault keeps the
  new copy only when that passkey holds one.
- `devices.revoke-passkey` asks `readNeeds` of `passkeyHooks` in its own write, and refuses when it
  answers anything.
- A passkey added with no label takes the name of the browser that added it.
- All passkeys share one random user handle. The options ask for a discoverable credential, user
  verification and no attestation.

### When something arrives in the middle

|                                 | Signing in or adding a passkey                                                                                   | A tap and its action                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| You forget something            | A session, code or passkey can't be forgotten                                                                    | A tap holds no words                                                                                                         |
| nixie is paused                 | Works                                                                                                            | Your own action runs. An approval waits with its tap and opens no window                                                     |
| A crash or a restart            | The options are gone, and the code is unspent. Start again. A `finish` whose answer was lost gets it on a repeat | The challenge and the window are gone. A committed action answers its stored result. A tap whose action never began is spent |
| The authenticator never answers | The options lapse after 5 minutes                                                                                | The same, and the card stays                                                                                                 |
| The same request twice          | `finish` answers the first result                                                                                | The stored result, with the second tap unused                                                                                |
| An older store                  | A session or code with no kind is the first kind. A code that no session made is still a host code               | Nothing kept                                                                                                                 |
| A restore                       | Every session and code ends, and you sign in with a host code. Passkeys return as they were in the copy          | Approvals in the copy are asked again                                                                                        |

## Getting back in

1. On the computer that runs nixie, ask for a sign-in code.
2. Sign in with it. nixie offers to add a passkey.
3. Tick "Remove my other passkeys" and add one. nixie asks for this itself when its address changed
   or ten passkeys are live.
4. If you had locked secrets, type your recovery code.
5. Press Approve again on the card that was waiting.

When a browser is locked and its passkey is gone, press "Sign out" on the cover first. Until then, a
stolen session can read, but it can't widen a rule, add a passkey or open a locked secret.

## Designer's calls and assumptions

- **One host code does the whole setup.** Only a person at the host can print one. v1's second code
  protects a session stolen in its first 15 minutes, and costs every new user a step.
- **Devices checks the tap, and not the web server.** Passkeys, challenges, the window and the lock
  end together, so one owner keeps them in step.
- **SimpleWebAuthn checks the signatures,** behind one internal function. It reaches nothing
  outside, so a module may use it. Another library changes that function and no contract.
- **The window counts for an action that widens access.** A tap for each rule you change would teach
  you to tap unread.
- **A restore ends every session.** Otherwise a phone you signed out after the copy was made would
  be signed in again, and nobody would notice. Keeping them would save one sign-in.
- **Assumes a phone, Safari and Firefox behave as Chrome does.** A software passkey in Chrome added
  itself and tapped at `http://localhost`, but not at `127.0.0.1`.

## Accepted risks

- **A stolen session can use an open window** for what is left of its ten minutes. You see each
  action in activity, and signing that browser out ends it.
- **A session stolen within 15 minutes of its host code can add a passkey.** Your own then fails
  with `code-used`, or you see it in the list of passkeys. It signs nobody in by itself, and a new
  code from the host removes it.
- **An act that needs no tap, sent before a lock, can commit after you unlock.** The session could
  have sent it again by then. You see it in activity.
- **A session from before this change doesn't end with the browser whose code made it.** The list
  says that its maker is unknown, and you sign it out there.
- **Passkeys you removed after a copy was made come back with a restore.** The page lists them, and
  using one still needs a session signed in from the host.

## Build order

1. Make devices a core service, first in `services`, with kinds, names, hooks,
   `devices.sign-out-all` and `neverForgotten`. Add it to the core kinds, its zone and its edge.
2. Add fixed tokens, `staysWhileOpen`, and `waitForClose` for the end of a session.
3. Add passkeys, taps and the window, and then turn `tapLevels` on. A tap and a window already carry
   `lockNumber`.
4. Build [the lock](browser-lock.md), with the purpose `unlock`.
5. Add `salt`, `lockCopy`, `neededFor` and `passkeyHooks`, once the vault has locks.

**Write these tests first:**

- An act refused for a tap, then tapped, commits once and opens the window.
- A window read before a lock commits nothing after the unlock.
- A browser signed out between its check and its answer approves nothing, and one signed out before
  the hold of its answer has no answer held.
- A code spent after a copy was made signs nobody in once that copy is restored.

## Done when

- [ ] In a real browser with a software passkey, you widen a rule, tap, and the rule changes. A
      second widening within ten minutes asks for no tap, and one in another browser does.
- [ ] A stale, held or closed answer to a card opens no window.
- [ ] An action whose session was signed out, or locked, while it prepared writes nothing.
- [ ] A removed passkey refuses the approval it gave during a pause, and the card opens again.
- [ ] A passkey that locked secrets need can't be removed, and none can be forgotten.
- [ ] After every passkey is lost, a host code brings you back, and the recovery code opens a locked
      password.
- [ ] A restored store has no live session or code at its first answered request, and a second start
      ends none.
- [ ] A store from before this change opens with every browser still signed in.
- [ ] By hand, adding a passkey and tapping work on a phone, in Safari and in Firefox.
- [ ] Each v1 test named above passes in its v2 form.

## Builder decides

- The tables, and how the memory of challenges and windows is kept.
- The wording of refusals, starting from v1's.
