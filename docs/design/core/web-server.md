# The web server

- **Decision records:** [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0069](../../decisions/0069-operations-are-the-only-api.md)
- **Read with:** [devices and taps](devices-and-taps.md), which owns sessions, taps and the lock,
  [connections, frames and sign-in returns](web-connections.md), and
  [the web client](web-client.md), which owns pages and unsent messages

Your browser and a wall screen reach nixie through one web server. Today that server lives inside
the app. An action runs as the device that asked, while an upload, a file read and the live feed run
as you, with no device named. This design makes the server a core package, `modules/http-surface`,
where everything a device does runs as that device's own session, and where a button pressed twice
acts once.

## Shape

```mermaid
flowchart LR
  client[browser, screen or script] --> listener[local-server adapter]
  listener --> entry[entry checks]
  entry -->|token| check[devices checks it]
  check -->|session and its kind| capability[that session's capability]
  capability --> act[act, find, list]
  capability --> files[uploads and file bytes]
  capability --> feed[live feed]
  capability --> socket[connections]
```

## Behaviours

| What v1 does                                                                            | v2          | v1 test to carry across, or the reason for a change                                                                                         |
| --------------------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Refuses a call with no client header, so another site's form runs nothing               | kept, built | None. v2's transport test has it                                                                                                            |
| Prefers a bearer token to the cookie, even when the bearer token fails                  | kept, built | None. v2's transport test has it                                                                                                            |
| Answers a method other than POST with 405, and an unknown path with 404                 | kept, built | None. v2's transport test has it                                                                                                            |
| Lets no other site draw nixie's pages in a frame                                        | kept        | `it gives the device page a content security policy that forbids framing`                                                                   |
| Keeps a rendered page private to its browser                                            | kept        | `it marks a rendered page private to the browser that asked for it`                                                                         |
| Caches a hashed file for a year, and the manifest and icons for an hour                 | kept        | `it serves the web app manifest for an hour`, `it serves an app icon for an hour`                                                           |
| Lets a screen reach only its own calls                                                  | kept        | `it lets a device session reach only the paths of its own device`. The kind's column replaces v1's list of paths                            |
| Refuses a signed-in screen that types another code                                      | kept        | `it refuses a live device session an enrolment`                                                                                             |
| Lets a configured read-only token read the conversation and the tasks, and nothing else | kept        | `it resolves a read-only token to the read-only caller`, `it writes no identity row and no refusal for a read-only token`                   |
| Checks the session again inside the write of a message or a task control                | kept        | `it refuses a forget from a session revoked after the call resolved it`. It now holds for every action                                      |
| Answers a repeat of a press from the same session with the first result                 | kept        | `it refuses a client action ID that came before for another record`                                                                         |
| Refuses the same ID from another session                                                | changed     | An ID belongs to one session, so two sessions with one ID are two presses                                                                   |
| Opens the feed from the last event seen, and misses none                                | kept, built | `#live.follow resumes from the last event ID with exactly the records it missed`                                                            |
| Ends the feed when the session is revoked                                               | kept, built | `#live.follow ends with UNAUTHORIZED once the session is revoked`                                                                           |
| Ends it too when that happens between the check and the first event                     | kept        | `#live.follow ends with UNAUTHORIZED when the session is revoked right after its check passes`. Today the feed runs on until the next check |
| Streams one thread's records to a page that shows it                                    | changed     | v2's feed carries every event's clear part, and the page reads again what changed                                                           |
| Counts a session as present only from a beat its page sends while on screen             | kept        | `#sessions.shown holds the session present, and a stream alone does not`                                                                    |
| Clears that beat when the browser locks                                                 | kept        | None found. The builder writes one                                                                                                          |
| Counts the pages that watch a thread, for the working line                              | kept        | `#live.follow leaves pages without an activity request or a thread out of the viewer count`                                                 |
| Refuses private requests while a browser is locked                                      | kept        | `it refuses private reads on the locked session and leaves another session open`                                                            |
| Serves a picture's thumbnail, at most 512 pixels, and keeps no copy                     | kept        | `#images.readBytes serves a WebP thumbnail with a long edge of at most 512 pixels`                                                          |

## Contracts

### Building the server

```ts
// Before the features. A dropped preview is a line of the log.
const live = createLiveFeeds({ clock, ids, log });
live.watchers; // the working line
live.readLastShownAtMs(); // the notifier. Of any session; null since nixie started
live.previewsFor('working-line'); // → (preview) => void. Adds the feature's name
live.writeTurnPreview(preview); // the agent's own kinds

// After the host.
const web = createHTTPTransport({
  signedIn, // the devices service
  live,
  openCapability: (caller) => openColumn(caller),
  readHeadSeq: host.readHeadSeq, // for a feed's first event
  readCurrentPreviews, // what holds as a feed opens, such as the running turn
  finishSignIn: secrets.finishSignIn,
  // From whatever seals values under a passkey's key, here the vault, each over the host's reads.
  // Left out by an app where no key goes with a tap.
  tapKeys: {
    readNeeds: vault.readLockNeeds,
    run: vault.runWithTapKey,
    readCopies: vault.readLockCopies,
  },
  files: files.web, // or null
  connections: [calls.sound, computer.watch, screens.view],
  framePages: [screens.page],
  origin: 'https://nixie.example',
  clock,
  sessionRecheckMs: 30_000,
  log,
});

// adapters/local-server owns the socket and the web client's files.
// → { kind: 'refused', reason: 'already-running' | 'host-socket' | 'port', detail } when it can't serve
const { listening } = await serveStarting({
  listen: { hostname: '127.0.0.1', port: 7300 }, // null opens the host socket alone
  origin,
  webDir,
  socketPath, // beside the store, for the host commands
  clock,
  log, // hears of each request that failed, by its error's class
});
listening.attach({ web, health, commands }); // until then health answers, and all else gets 503
// commands: openHostCommands(host), the host actor's column, and readHealth, which reports each
// part's health. Until now the socket answered health with 'unready', and all else with 'starting'.
// A distribution with no network passes a null web. A backup or an export it leaves out answers UNSUPPORTED.
listening.endRequests(); // ends feeds and connections with STOPPED, and answers a new request 503
await host.stop({ graceMs }); // an action under way still gets its answer
await listening.stop(); // closes the port, then the socket
```

```ts
// The http-surface module.
type Caller =
  | { kind: 'session'; sessionID: string; sessionKind: string }
  | { kind: 'reader'; name: string } // a live check with no session. Its name is its kind
  | { kind: 'signed-out' }; // for session.enrol alone, which acts as the sign-in actor

type OpenCapability = (caller: Caller) => OperationCapability;
// host.capability(kind.actor, capabilities.for(kind.name), { transport: 'http', inspection: true, cause })
// The cause names the session.

// The kernel declares HealthPort, as health-and-logs.md shows.
```

### A press that acts once

```ts
await nixie.operations.act({
  operation: 'reminders.set',
  input,
  clientActionID: '6b0f…', // one press, up to 200 characters. Left out for a read
});
// The same ID, operation and input → the first result, whether it ended or still waits.
// The same ID and operation with another input → CLIENT_ACTION_ID_REUSED, 409.
// The same ID with another operation is another press.

await nixie.operations.find({ operation: 'conversation.post', clientActionID });
// → the result of that press, or null when none began. It never acts
```

### A press that takes a tap

```ts
await nixie.operations.act({ operation: 'tasks.raise-limits', input, clientActionID });
// → { kind: 'needs-tap', level: 'recent', hasPasskey: true }

const asked = await nixie.session.askTap({
  purpose: { kind: 'act', operation: 'tasks.raise-limits', input },
});
// → { kind: 'asked', options, passkeys, tapKey? } or { kind: 'no-passkey' }
// passkeys: [{ passkeyID, credentialID }], so the page can tell whose copy a passkey opens
// tapKey: { salt, copies, opens? }, left out for a tap that has to do with no key. opens is { keyID, sealedKey }.
// For add-passkey there is no opens, and the page makes the new passkey's copy from the others

await nixie.operations.act({
  operation: 'tasks.raise-limits',
  input,
  clientActionID, // the same one
  tap: { evidence, key: { keyID, key } }, // key only when tapKey.opens was given
});
// → { kind: 'done', value } or { kind: 'tap-refused', why: 'lapsed' }
// why is 'wrong-key' when the key opens nothing of what the action needs. The act then never ran
```

```ts
// The web server. The one place that says whether a press did what was asked.
isNewAndDone(foundBefore, result); // → boolean, for settle() and for tapKeys.run
```

### The page's own calls

```ts
session.current({}); // → { sessionID, sessionKind, deviceName, actor, lock }
// …with a null deviceName when nixie can't read it
session.signOut({}); // → { ended: ['laptop', 'kitchen screen'] }, as devices.sign-out answers
session.askTap({ purpose }); // also { kind: 'unlock', lockNumber } and { kind: 'add-passkey' }
session.unlock({ lockNumber, evidence }); // → { kind: 'open', lock } | { kind: 'refused', why, lock? }
session.beginPasskey({ by, endsOthers }); // → Begun, from devices
session.finishPasskey({ clientActionID, response, label, keyCopy }); // → Added, from devices. keyCopy may be left out
session.recordInput({ lockNumber }); // → { locksAtMs } or null
```

None of these is an operation. Each carries a proof, comes too often for the log, or must leave no
copy in an action.

### What a page shows

```ts
const feed = await nixie.live.follow({ afterSeq, previews: true });
// first event → { kind: 'opened', headSeq, feedID }

await nixie.live.show({ feedID, threadID }); // now, on each change, and every 60 s while on screen
await nixie.live.show({ feedID, threadID: null }); // on screen, and showing no thread
```

```ts
interface Watchers {
  read: (threadID: string) => number; // feeds that said within 90 seconds that they show it
  subscribe: (onChange: () => void) => () => void;
}

// One more kind of preview, for any feature.
type WirePreview =
  | ExistingPreview
  | { kind: 'feature'; name: string; threadID: string; value: JsonValue }; // name: 'working-line'
```

## Constraints

### Who is asking

- Every action, upload, file read, feed and connection runs on the capability of the checked
  session, and its cause names that session. The server holds no capability of its own. Signing out
  runs this way too.
- An upload that is in no message yet belongs to the session that made it. Another session can
  neither post it nor open it.
- The server checks who asks before it reads the input of a call. A call's handler gets the session
  from that check, so no handler can run without one. `session.enrol` alone takes somebody signed
  out.
- A session lists and runs only what its kind's column holds.
- A reader lists and runs only its own reads, and each is recorded as routine. It gets no feed,
  upload, connection, sign-in, tap or `clientActionID`: each answers `FORBIDDEN` with 403.
- `session.enrol` answers `FORBIDDEN` to a reader, and to a browser whose cookie holds a live
  session of any kind but the first. An ended session never stops it. The server asks
  `sessions.checkCode` before it acts, so a code that can sign nobody in adds nothing to the log.
- A new action whose session ended while it prepared is refused as it commits. Devices' guard does
  it. Signing a device out calls off nothing that it had already asked for.
- A failed check of a session closes nothing and signs nobody out.

### The lock

- A locked session may run `session.current`, `session.askTap` for an unlock, `session.unlock` and
  sign out, and run each operation that `signedIn.canRunLocked` allows. Anything else answers
  `SESSION_LOCKED` with 423.
- A lock closes the session's feeds and clears what its pages showed. So does the end of a session,
  because nobody looks at nixie on a browser that is signed out.

### Taps

- `askTap` works out the digest of the input inside the server, without the fields that the
  operation marks as secret input. The server stores, logs and echoes nothing of that input.
- An act needs a tap when it is `denied` with `canRetry`, or when `kernel.answer` is `done` with
  `not-run` around such a deny. Neither uses up the `clientActionID`.
- The server looks up a repeated `clientActionID` before it takes a tap. When it finds an action, it
  acts under the same key with no tap, so the kernel compares the input and answers. The kernel
  can't compare a [secret field](../../architecture/actions.md#secret-fields), so a page sends a
  changed secret under a new `clientActionID`.
- Two acts of one session under one `clientActionID` go one after the other.
- Only a session of the first kind asks for a tap or adds a passkey. Any other answers `FORBIDDEN`.
- Evidence that fails refuses the act, also while a window is open.
- An act that brings no tap takes `taps.readWindow`, and never restarts the window.
- `isNewAndDone` is true when the lookup found nothing and the action ended `done`, `sending` or
  `sent`. For `kernel.answer` the value must also be `answered`, and the action behind it must have
  ended in one of those ways. A held, stale or closed answer is false.
- A tap's key goes to `tapKeys.run` and nowhere else, and only after the tap was verified. The
  server passes on the ID of the action that the call starts, so the key belongs to that action
  alone.
- For `add-passkey` and `beginPasskey`, the server takes the salt from `tapKeys.readCopies`.
- With no passkey yet, `hasPasskey` is false. The page takes you through adding one, then finishes
  the press.

### A press

- The kernel's key is the operation and `<sessionID>/<clientActionID>`.
- [The web client](web-client.md) says how long an ID lasts and when a page tries again.
- `session.enrol` and `devices.issue-code` keep an ID of their own and take no `clientActionID` on
  the wire, because a repeat must give the secret again.
- `conversation.post` loses its `key` input and its `repeat` output. A new message's key is its
  action's ID, and a stored message keeps the key it has. A script that wants one message from two
  tries sends a `clientActionID`.

### Live

- Only the first kind of session has a feed, with previews. A screen works through its own
  connection, and so never hears of another screen or of your conversation.
- A tab holds one feed, and only while it is on screen, because a browser without HTTP/2 opens six
  connections to one address. A page's connections come beside it.
- The server waits on `signedIn.waitForClose` first, checks the session again, and only then sends a
  feed's first event. It also checks the token every `sessionRecheckMs`, as an open feed and not as
  a use.
- When `waitForClose` itself fails, the server closes the feed as if the browser had locked, and
  signs nobody out.
- A lock ends a feed with `SESSION_LOCKED`, an ended session with `UNAUTHORIZED`, and a stop of
  nixie with `STOPPED`. After a stop the page keeps its session.
- Each time a feed opens, it gets what holds now, such as the running turn, before any event.
- An open feed never counts as you being there. Only `live.show` does, for 90 seconds. It adds no
  event, and is refused for a feed of another session.
- `live.show` checks its token as an open feed does, which doesn't count as a use. So the call every
  60 seconds keeps no session from lapsing.
- A preview is never kept. One of kind `feature` holds at most 4 KB, and a larger one is dropped
  with a warning.

### Files

- The server refuses an upload on its type and its length before it reads a byte. It stops reading
  at the length the client gave, and stores nothing when the bytes don't match.
- A file's name goes to the files module with the bytes, so the upload's own action never holds it.
- `GET /rpc/files/<file>?size=thumbnail` answers a WebP of at most 512 pixels on its long side, made
  on each read. A file with no thumbnail answers 404.
- A file read waits on `waitForClose` first and checks the session again before its first byte. A
  lock or an ended session stops the bytes that haven't gone.
- File bytes go out with `attachment`, `nosniff` and `private, no-store`.

### Listening

- The server listens on this machine alone unless the deployment names an address. An address that
  others can reach needs an `origin`, or nixie refuses to start.
- An `origin` is `https`, or `http` on localhost. The server never trusts a forwarded host.
- Each of nixie's own pages carries `frame-ancestors 'none'`, `frame-src about: 'self'`,
  `X-Frame-Options: DENY` and `private, no-store`.
- A built file with a hash in its name is cached for a year. The manifest, the icons and the service
  worker are cached for an hour.
- `/health/live` is 200 whenever the listener answers. `/health/ready` is 503 for `unready` alone.
  Both give one status word to anybody, and the full report is an operation.
- When nixie fails to answer a request, the client gets 500 and no word of the error. When a body
  fails after its headers went out, the server cuts the connection. Either way the error's class is
  in the [log](health-and-logs.md).
- nixie never locks out a wrong token. A token holds 256 random bits, so guessing gains nothing, and
  a lockout would let a stranger shut you out.

### What arrives in the middle

| Arrives                | An action                                                                                                                    | An upload or a file read                                                                     | A feed                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| a forget               | A repeat of a press whose record was forgotten says so, and never acts again                                                 | A forgotten upload can't be posted, and its later bytes are dropped. A file being read stops | It carries the erasure, and the page reads again |
| a pause                | Runs. The kernel holds what must wait, and an approval waits with its tap                                                    | Runs                                                                                         | Goes on                                          |
| a crash or restart     | The client tries again with the same ID. A tap that was verified and led to no action is spent, so the page asks for another | An upload with missing bytes is swept, and the client sends the file again                   | The page opens a new one from the last event     |
| a silent service       | The request returns `sending` after the kernel's wait                                                                        | Not touched                                                                                  | Not touched                                      |
| the same request twice | One action                                                                                                                   | Two uploads, and the unused one is swept                                                     | Two feeds, which is harmless                     |
| an older store         | Not touched                                                                                                                  | Not touched                                                                                  | Not touched                                      |

## Shared with other pieces

| Contract                                                                                                     | Owner                                           | Who relies on it                                                   |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------ |
| `check`, `waitForClose`, `canRunLocked`, `taps`, `passkeys`, `unlock`, `operations` and the kinds of session | [devices and taps](devices-and-taps.md)         | this server, which keeps no session of its own                     |
| `canRetry`, `once`, `findAction`                                                                             | [kernel actions](../../architecture/actions.md) | this server                                                        |
| `readLockNeeds`, `runWithTapKey`, `readLockCopies`                                                           | [the vault](../features/vault-locks.md)         | this server. A distribution without the vault leaves `tapKeys` out |
| `writeUpload`, `readOpened` and `readThumbnail`                                                              | [files](files.md)                               | this server                                                        |
| `watchers`, `readLastShownAtMs` and `previewsFor`                                                            | this server                                     | the working line, notifications, any feature                       |
| The health answer                                                                                            | [backup and health](backup-and-health.md)       | the listener                                                       |

The module imports the kernel's types, the contract and `libs/`. It declares the ports it needs from
devices, files, secrets and whatever takes a tap's key.

## Designer's calls and assumptions

- **Every action goes through one endpoint, `act`.** The kernel has one way in, so the page, the
  tools and scripts all take the same path through the rules, and a new operation changes no server
  code. The cost is that each action looks alike in the browser's network tab. Turned down: an
  address for each operation, which nothing needs yet.
- **The listener is an adapter,** because a module does no I/O. A second distribution uses the same
  one, and a test calls the transport directly.
- **An ID is not checked across operations.** That takes a second index, for a client fault that
  does no harm.
- **The server never trusts a forwarded host.** A forwarded header needs no setting, and any client
  can send one when no proxy strips it.
- **`operations.digest` goes, and `operations.download` stays.** `askTap` makes the first useless to
  a page. The second serves an operation whose output is a file.

## Accepted risks

- **A page left open over an upgrade can have a press refused,** when the operation it uses changed.
  A reload mends it.
- **A notice waits up to 90 seconds after a tab closes badly.** nixie still counts that tab as on
  screen. The notice then arrives.

## Build order

1. Move the server out of the app into `modules/http-surface` with its tests, with `createLiveFeeds`
   and every action on the caller's own capability.
2. Move the listener into `adapters/local-server`, with `attach`, the cache headers and the frame
   headers.
3. Add `clientActionID` and `find`, and drop `key` and `repeat`, in one change across the contract,
   the conversation, the web client and the verify tool.
4. Add the kinds of session and reader tokens.
5. Add taps, once devices has passkeys, and the retry of a press under the same `clientActionID`.
   Until then `tapLevels` asks for none. `lock`, `unlock`, `recordInput` and a tap's `key` wait for
   the two steps after it.
6. Add the lock.
7. Add `tapKeys`, once the vault has locks.

**Write these tests first:**

- An act denied for a tap, then tapped under the same `clientActionID`, runs once.
- A card approved with no window open, then tapped under the same ID, approves once.
- A stale answer to a card opens no window.
- A session revoked between a feed's check and its first event gets `UNAUTHORIZED` and no event.

## Done when

- [ ] Neither of two real sessions can claim, open or post the other's upload.
- [ ] A session revoked while its action prepares writes nothing.
- [ ] The same press sent twice at once acts once, and a post whose answer was lost posts once after
      a restart.
- [ ] A press that needs a tap succeeds under the `clientActionID` it began with.
- [ ] The same ID with another input answers 409.
- [ ] A page of another site can't show nixie in a frame, in a real browser.
- [ ] A screen's session gets no feed.
- [ ] The second distribution serves its pages with this module and this adapter, and no server code
      of its own.
- [ ] Each v1 test named above passes in its v2 form.

## Builder decides

- Names inside the package, and how the registry of feeds is kept.
- The wording of each refusal.

## Out of scope

- How a feature draws something rich inside the conversation.
- What a tap proves, and how a lock is set or opened.
- A public package of the API's types.
- A list of what waits for you. [Kernel actions](../../architecture/actions.md) gives the questions.
- A page to write to a thread that is neither the conversation nor a task. No feature needs it.
- A command line for nixie's actions. It would be one more client of this server, and nobody needs
  it yet. The host's own commands only run the machine, and use their own socket.
