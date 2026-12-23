# The web server

- **Decision records:** [0066](../../decisions/0066-presence-is-opaque-evidence.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0069](../../decisions/0069-operations-are-the-only-api.md)
- **Read with:** [devices and taps](devices-and-taps.md), which owns sessions, taps and the lock,
  and [the web client](web-client.md), which owns pages and unsent messages

Your browser, a wall screen and the command line all reach nixie through one web server. Today that
server lives inside the app, and only actions run as the device that asked. An upload, a file read
and the live feed run as you, with no device named. This design makes the server a core package,
`@heynixie/http-surface`, where everything a device does runs as that device's own session. It also
gives a feature a two-way connection and a page in a frame, and makes a button pressed twice act
once.

## Shape

```mermaid
flowchart LR
  client[browser, screen or script] --> entry[entry checks]
  entry -->|token| check[devices checks it]
  check -->|session and its kind| capability[that session's capability]
  capability --> act[act, find, list]
  capability --> files[uploads and file bytes]
  capability --> feed[live feed]
  capability --> socket[live connection]
  frame[a page in a frame] -->|ticket, no session| page[the feature's page]
```

## Behaviours

| What v1 does                                                                                  | v2          | v1 test to carry across, or the reason for a change                                                                                                |
| --------------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refuses a call with no client header, so another site's form runs nothing                     | kept, built | None. v2's transport test has it                                                                                                                   |
| Prefers a bearer token to the cookie, even when the bearer token fails                        | kept, built | None. v2's transport test has it                                                                                                                   |
| Answers a method other than POST with 405, and an unknown path with 404                       | kept, built | None. v2's transport test has it                                                                                                                   |
| Lets a screen reach only its own calls                                                        | kept        | `it lets a device session reach only the paths of its own device`. The kind's column replaces v1's list of paths                                   |
| Lets a configured read-only token read the conversation and the tasks, and nothing else       | kept        | `it resolves a read-only token to the read-only caller`, `it writes no identity row and no refusal for a read-only token`                          |
| Records refused tokens, and nothing for a request with no token                               | kept        | [Devices and taps](devices-and-taps.md) owns both, with their tests                                                                                |
| Checks the session again inside the write of a message or a task control                      | kept        | `it refuses a forget from a session revoked after the call resolved it`. It now holds for every action                                             |
| Answers a repeat of a press with the first result, and refuses the same ID for something else | kept        | `it refuses a client action ID that came before for another record`, `it refuses another device's retry of the action`                             |
| Opens the feed from the last event seen, and misses none                                      | kept, built | `#live.follow resumes from the last event ID with exactly the records it missed`                                                                   |
| Ends the feed when the session is revoked, also between its check and its first event         | kept, built | `#live.follow ends with UNAUTHORIZED when the session is revoked right after its check passes`                                                     |
| Streams one thread's records to a page that shows it                                          | changed     | v2's feed carries every event's clear part, and the page reads again what changed                                                                  |
| Counts a session as present only from a beat its page sends while on screen                   | kept        | `#sessions.shown holds the session present, and a stream alone does not`, `it calls sessions.shown again each minute while the page stays visible` |
| Clears that beat when the browser locks                                                       | kept        | None. The builder writes one                                                                                                                       |
| Counts the pages that watch a thread, for the working line                                    | kept        | `#live.follow leaves pages without an activity request or a thread out of the viewer count`                                                        |
| Closes private feeds and refuses private requests while a browser is locked                   | kept        | `it stops serving a full session’s frame when the browser locks`                                                                                   |
| Lets you mute or end a call after the browser locked by itself                                | kept        | None found. The builder writes one                                                                                                                 |
| Opens the computer's view with a one-time ticket and the session's cookie                     | changed     | The connection opens by running its operation, so the rules and the record cover it, and a ticket adds nothing                                     |
| Serves a page in a frame by a ticket, with no session and no client header                    | kept        | `it serves a page by its frame ticket with no session and no client header`, `it answers 404 for a frame ticket that nobody issued`                |
| Names nixie's own address in a frame's policy                                                 | kept        | `it names its own origin in the policy of a frame`                                                                                                 |
| Serves a public package's file with no credentials, cached for good                           | kept        | The policy and headers below                                                                                                                       |
| Finishes an outside sign-in only for the session that started it, once                        | kept        | `it forwards the session of the browser to the API as a bearer token`, changed for the new return page                                             |
| Serves a picture's thumbnail, at most 512 pixels, and keeps no copy                           | kept        | `#images.readBytes serves a WebP thumbnail with a long edge of at most 512 pixels`                                                                 |

## Contracts

### Building the server

```ts
// The distribution
const web = createHTTPTransport({
  signedIn, // the devices module: tokens, locks, taps and passkeys
  openCapability: (caller) => openColumn(caller), // the column of its kind, or of its reader
  finishSignIn: secrets.finishSignIn,
  files: files.web, // or null
  liveConnections: [calls.sound, computer.watch, screens.view],
  framePages: [screens.page, mcp.page],
  previewOperation: 'conversation.post',
  readHeadSeq,
  readCurrentPreviews,
  clock,
  sessionRecheckMs: 60_000,
  printFailure,
});

const server = serveHTTP({
  web,
  listen: { hostname: '127.0.0.1', port: 7300 },
  origin: 'https://nixie.example', // null on this machine alone
  webDir,
  health,
});
```

```ts
// The http-surface module.
interface HTTPTransport {
  answerRequest: (request: Request) => Promise<Response>;
  openConnection: (request: Request, server: Bun.Server) => Promise<Response | undefined>;
  websocket: Bun.WebSocketHandler;
  writePreview: (preview: WirePreview) => void; // best effort, to feeds that are open now
  watchers: Watchers;
  readLastShownAtMs: () => number | null; // of any session; null since nixie started
}

type Caller =
  | { kind: 'session'; sessionID: string; sessionKind: string } // the action's cause names the session
  | { kind: 'reader'; name: string };

type OpenCapability = (caller: Caller) => OperationCapability;

interface HealthPort {
  readStatus: () => Promise<'ready' | 'degraded' | 'unready'>;
}
```

### A press that acts once

```ts
await nixie.operations.act({
  operation: 'reminders.set',
  input,
  clientActionID: '6b0f…', // one press, up to 200 characters. Left out for a read
});
// The same ID and input again → the first result, whether it ended or still waits.
// The same ID with another operation or input → CLIENT_ACTION_ID_REUSED, 409

await nixie.operations.find({ operation: 'conversation.post', clientActionID });
// → the result of that press, or null when none began. It never acts
```

The server passes `<sessionID>/<clientActionID>` to the kernel as `once`, and `find` reads
`findAction`. So `conversation.post` takes no key of its own, and a message is keyed by its action.

### An action that takes a tap

```ts
await nixie.operations.act({ operation: 'tasks.raise-limits', input, clientActionID });
// → { kind: 'needs-tap', level: 'recent', hasPasskey: true }

const asked = await nixie.session.askTap({ operation: 'tasks.raise-limits', input });
// → { kind: 'asked', options } or { kind: 'no-passkey' }

await nixie.operations.act({
  operation: 'tasks.raise-limits',
  input,
  clientActionID,
  tap: { evidence },
});
// → { kind: 'done', value } or { kind: 'tap-refused', why: 'lapsed' }
```

`session.unlock`, `session.beginPasskey` and `session.finishPasskey` pass their input to the devices
module in the same way. None of them is an operation, because each carries a proof that the kernel
would store.

### What a page shows

```ts
const feed = await nixie.live.follow({ afterSeq, previews: true });
// first event → { kind: 'opened', headSeq, feedID }

await nixie.live.show({ feedID, threadID }); // now, on each change, and every 60 s while on screen
await nixie.live.show({ feedID, threadID: null }); // on screen, and showing no thread
```

```ts
interface Watchers {
  // Feeds that said within the last 90 seconds that they show the thread.
  read: (threadID: string) => number;
  subscribe: (onChange: () => void) => () => void;
}

// One more kind of preview, which any feature may send through the port the distribution gives it.
type WirePreview =
  | ExistingPreview
  | { kind: 'feature'; name: string; threadID: string; value: JsonValue }; // name: 'working-line.line'
```

### A two-way connection

```ts
// The calls feature. The page opens /rpc/connect/calls.listen?input={"call":"c4"}
const sound: LiveConnection = {
  operation: 'calls.listen', // runs first, as the session that asks
  maxWaitingBytes: 4 * 1024 * 1024, // about 80 seconds of sound. 1 MiB when left out
  staysWhenLocked: true,
  open: (value, socket) => joinCall(readCallID(value), socket),
};
```

```ts
interface LiveConnection {
  operation: string;
  maxWaitingBytes?: number;
  staysWhenLocked?: true; // its feature ends it for a lock you press
  open: (value: unknown, socket: ConnectionSocket) => ConnectionHandlers;
}

interface ConnectionSocket {
  sessionID: string;
  send: (data: string | Uint8Array) => boolean; // false once the connection has ended
  readWaitingBytes: () => number;
  close: () => void;
}

interface ConnectionHandlers {
  receive: (data: string | Uint8Array) => void;
  closed: () => void; // once, whoever ended it
}
```

### A page in a frame

```ts
const page: FramePage = {
  name: 'screens', // GET /rpc/pages/screens/<path>
  answer: async (path, { origin }) => {
    const opened = await readTicket(path); // the ticket in the path is the only permission

    return opened === null
      ? null // 404
      : {
          body: opened.html,
          mediaType: 'text/html',
          policy: { scripts: [origin], images: [origin] },
        };
  },
};
```

```ts
interface FramePage {
  name: string;
  answer: (path: string, asked: { origin: string }) => Promise<FrameAnswer | null>;
}

interface FrameAnswer {
  body: string | Uint8Array;
  mediaType: string;
  policy?: FramePolicy; // left out, the page loads nothing and runs nothing
  isPublicForever?: true; // one exact version of a public package's file
}

// Origins, each checked by the server. Inline scripts and styles are allowed once policy is set.
interface FramePolicy {
  scripts?: readonly string[];
  styles?: readonly string[];
  images?: readonly string[];
  fonts?: readonly string[];
  connects?: readonly string[];
}
```

### Coming back from an outside sign-in

```ts
buildSignInReturnURL('https://nixie.example'); // → 'https://nixie.example/sign-in/return'
```

```http
GET /sign-in/return?state=s1&code=c1
303 Location: /sign-in/finish#state=s1&code=c1
Cache-Control: no-store
Referrer-Policy: no-referrer
```

```ts
// The page at /sign-in/finish clears the fragment, then calls this as its own session.
await nixie.session.finishSignIn({ state, code, error });
// → { kind: 'finished', to: '/settings/connections/k3' } or { kind: 'refused', reason: 'not-found' }

// The secrets service answers it. It is no operation, because the kernel would store the code.
type FinishSignIn = (asked: {
  sessionID: string;
  state: string;
  code: string | null;
  error: string | null;
}) => Promise<{ kind: 'finished'; to: string } | { kind: 'refused'; reason: SignInRefusal }>;

type SignInRefusal = 'not-found' | 'other-session' | 'provider-refused' | 'provider-unreachable';
```

### What needs you

The distribution lists what can wait for you, and passes the list to the module that tells you. That
module declares the two types below, and no feature mentions a notice.

```ts
const needsUser: readonly WaitingSource[] = [
  { wakesOn: ['kernel.question'], read: readWaitingQuestions },
  { wakesOn: ['computer.handover'], read: computer.readWaiting },
];

createNotifications({ sources: needsUser, readLastShownAtMs: web.readLastShownAtMs /* … */ });

// Inside the notifier
kit.worker({
  name: 'notice',
  wakesOn: { subjectTypes: sources.flatMap((source) => source.wakesOn) }, // built
  work: async (context) => compareWithShown(context, await readAll(sources)),
});
```

```ts
interface WaitingSource {
  wakesOn: readonly string[]; // subject types whose changes can change the answer
  read: WiredReadPort<[], readonly WaitingItem[]>;
}

interface WaitingItem {
  subject: SubjectRef;
  sinceMs: number;
  level: 'silent' | 'alert' | 'urgent'; // urgent passes quiet hours
}
```

## Two cases against the contract

**A call, from start to a locked phone.** Your phone presses Answer, with a `clientActionID`. It
opens `calls.listen`, which runs as the phone's session, so a rule can refuse it and activity shows
it. Sound then goes both ways. The phone locks itself: the feed closes, private reads are refused,
and the call goes on, because its connection stays. You press Hang up, which is one of the
operations that a locked session of this kind may run. If you press Lock instead, the calls feature
hears of it from devices and ends the call.

**A sign-in that comes back to a locked browser.** You connect a garden service, tap, and leave for
its page. The browser locks while you type the password there. The return brings the state and the
code to `/sign-in/finish`, where the page shows the lock. You unlock, and the page finishes the
sign-in as the session that started it. Nothing was lost, and no server log held the code.

## Constraints

### Who is asking

- Every call, upload, file read, feed and connection runs on the capability of the checked session.
  The server holds no capability of its own.
- An action's cause names the session. No input can name another.
- An upload that is in no message yet belongs to the session that made it. Another session can
  neither post it nor open it.
- A session of a kind lists, runs and follows only what its column holds. It gets previews only when
  its column holds `previewOperation`.
- A reader lists and runs only its own reads. It gets no feed, upload, connection, sign-in, tap or
  `clientActionID`.
- An action whose session ended while it prepared is refused as it commits. The devices module's
  policy does it. An action that already waited for your answer still runs.
- The server waits on `signedIn.waitForClose` for each session with an open feed or connection, and
  closes them when it answers. It also checks each one's token every `sessionRecheckMs`.
- A failed check of a session closes nothing and signs nobody out.
- Signing a device out calls off nothing that it already asked for.

### The lock

- A locked session may read its lock, unlock, sign out, and run its kind's `whileLocked` operations.
  Anything else answers `SESSION_LOCKED` with 423.
- A lock closes the session's feeds, and each connection that doesn't stay. It clears what the
  session's pages showed.

### Taps

- `askTap` works out the digest of the whole input inside the server. The server stores, logs and
  echoes nothing of that input.
- The server looks up a repeated `clientActionID` before it takes a tap, so a repeat asks for none.
- Two acts of one session under one `clientActionID` go one after the other.
- Evidence that fails refuses the act, also while a window is open.
- The server calls `settle(true)` only for an act that newly ended as done. A stored result, a
  refusal, a question and a held act settle as false.
- `tapKey`, when the page sends one, goes to the secrets module and nowhere else, and only after the
  tap was verified.

### A press

- An ID protects one session. Two sessions that pick the same ID both act.
- [The web client](web-client.md) says how long an ID lasts and when a page tries again.
- `session.enrol` and `devices.issue-code` keep an ID of their own. They answer a secret, which the
  kernel never stores.

### Live

- A tab holds one feed, and only while it is on screen. A page's connections come beside it.
- Each time a feed opens, it gets what holds now, such as the running turn, before any event. So a
  page never shows a finished turn as running.
- An open feed never counts as you being there. Only `live.show` does, for 90 seconds.
- `live.show` adds no event. It is refused for a feed of another session.
- A preview is never kept, and one of kind `feature` holds at most 4 KB.
- A feature sends a preview under its own name, and the port refuses another.

### Connections and frames

- A connection opened with a cookie must come from `origin`, or from the request's own host when no
  `origin` is set. The server never trusts a forwarded host.
- The operation runs before the connection opens. Any result but `done` opens nothing, and the
  answer carries the result.
- One message holds at most 1 MiB. A client that leaves more than `maxWaitingBytes` unread is cut
  off, and told to try again.
- A connection carries no action. A client that wants one calls `operations.act`.
- A frame's page answers GET alone. Every answer carries `sandbox allow-scripts`, `nosniff` and no
  referrer. Its policy starts from `default-src 'none'`, and only nixie's own pages may frame it.
- An answer that isn't HTML carries `default-src 'none'; sandbox`, and any origin may load it,
  because the frame's own origin is opaque.
- Nothing from a frame is cached, except a file marked `isPublicForever`.
- A policy names whole origins. The server refuses anything else in one, so a page can't add a
  directive.

### Files

- The server refuses an upload on its type and its length before it reads a byte. It stops reading
  at the length the client gave, and stores nothing when the bytes don't match.
- A file's name goes to the files module with the bytes, so no action keeps it.
- `GET /rpc/files/<file>?size=thumbnail` answers a WebP of at most 512 pixels on its long side. It
  is made on each read, so a forget leaves no copy.
- File bytes go out with `attachment`, `nosniff` and `private, no-store`.

### Listening

- The server listens on this machine alone unless the deployment names an address. An address that
  others can reach needs an `origin`, or nixie refuses to start.
- An `origin` is `https`, or `http` on localhost.
- `/health/live` and `/health/ready` answer one status word to anybody. The full report is an
  operation.
- nixie never locks out a wrong token. A token holds 256 random bits, so guessing gains nothing, and
  a lockout would let a stranger shut you out.

### What needs you

- A source's `read` returns what waits now. A notifier compares it with what it showed, so a missed
  or repeated wake changes nothing.
- A wake carries no event and no words.
- A source that throws is reported, and the others still count.

### What arrives in the middle

| Arrives                | An action or an upload                                                                                                                            | A feed                                           | A connection                                                    | A return from a sign-in                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| a forget               | A forgotten upload can't be posted, and its later bytes are dropped. A repeat of a press whose record was forgotten says so, and never acts again | It carries the erasure, and the page reads again | The feature decides. The server holds none of its words         | The secrets service drops the pending sign-in with its connection                                      |
| a pause                | Runs. The kernel holds what must wait                                                                                                             | Goes on                                          | Goes on                                                         | Finishes, because you asked for it                                                                     |
| a crash or restart     | The client tries again with the same ID. An upload with missing bytes is swept, and the client sends the file again                               | The page opens a new one from the last event     | It closes, and the page opens it again by running the operation | The state is kept, so the page can try again. A code that was already spent answers `provider-refused` |
| a silent service       | The kernel's waiting rules hold. The request returns `sending` after its wait                                                                     | Not touched                                      | A client that stops reading is cut off                          | Answers `provider-unreachable` after 30 seconds, and the state still works                             |
| the same request twice | One action                                                                                                                                        | Two feeds, which is harmless                     | Two connections. The feature says which one counts              | The second answers `not-found`                                                                         |
| an older store         | Not touched. The devices module reads a session with no kind as its first kind                                                                    | Not touched                                      | Not touched                                                     | Not touched                                                                                            |

## Shared with other pieces

| Contract                                                                                           | Owner                                                                      | Who relies on it                                                    |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `checkToken`, `waitForClose`, `recordInput`, `taps`, `passkeys`, `unlock` and the kinds of session | [devices and taps](devices-and-taps.md)                                    | this server, which keeps no session of its own                      |
| `finishSignIn` and its refusals, and the use of a `tapKey`                                         | [secrets](secrets.md)                                                      | this server. MCP and Google give providers the one return address   |
| `once`, `findAction`, `follow` by column                                                           | the kernel, built                                                          | this server                                                         |
| `writeUpload`, `readOpened` and `readThumbnail`                                                    | [files](files.md)                                                          | this server                                                         |
| `LiveConnection`, `FramePage`, `Watchers`, `readLastShownAtMs`, the `feature` preview              | this server                                                                | calls, computer, wall screens, MCP, notifications, the working line |
| `WaitingSource`                                                                                    | the module that notifies declares the type; the distribution owns the list | notifications                                                       |
| The health answer                                                                                  | [backup and health](backup-and-health.md)                                  | this server                                                         |

## What other pieces asked for

| Asked for                                                               | Answer                                                                                        |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| A two-way connection, binary and text, with the waiting bytes readable  | Provided as `LiveConnection`, with a limit for each connection                                |
| Pages in a frame, with a policy for each page                           | Provided. The policy comes with the answer in place of a second call, so the two can't differ |
| One return address for every sign-in                                    | Provided                                                                                      |
| An address and an origin to listen on                                   | Provided                                                                                      |
| Ready, degraded and unready                                             | Provided as one word. The report is an operation                                              |
| Who watches a thread, and when a page last showed nixie                 | Provided through `live.show`                                                                  |
| A preview that any feature may send                                     | Provided, as one kind with a name                                                             |
| A thumbnail                                                             | Provided on the file route                                                                    |
| A read of a message by the key its sender gave                          | Provided for every action, as `operations.find`                                               |
| A page to write to a thread that is neither the conversation nor a task | Refused. No feature needs it                                                                  |

## Designer's calls and assumptions

- **The return from a sign-in goes through a page.** The page can wait for an unlock, and a request
  from another site never finishes anything. Finishing in the return itself is one step shorter, and
  loses the code when the browser is locked or signed out.
- **The return address is new.** Someone who registered v1's address with a provider adds this one
  when they connect the account again. Keeping v1's address would name one provider in the core.
- **The server never trusts a forwarded host.** `origin` says where nixie is reached. A forwarded
  header needs no setting, and any client can send one when no proxy strips it.
- **`serveHTTP` sits in the package.** A second distribution then copies no server code. The
  transport itself opens no socket, so tests call it directly.
- **The notifier wakes on other features' subject types.** The kernel lets a worker name any subject
  type that an installed feature declares, so it needs no change. The types come in as an option, so
  the notifier's own code names no feature.
- **Assumes browsers send `Origin` when they open a WebSocket.** The prototype's tests rely on it.
  The builder proves it in the browser lane, and refuses a cookie session with no `Origin`.

## Accepted risks

- **A call drops when a phone reads nothing for about 80 seconds.** You hear it stop, and the page
  joins the call again.
- **A sign-in started in one browser can't finish in another.** The page says which device to use,
  and you start again there.
- **A notice waits up to 90 seconds after a tab closes badly.** nixie still counts that tab as on
  screen. The notice then arrives.

## Builder decides

- Names inside the package, and how the feed registry is kept.
- The wording of each refusal.

## Done when

- Two real sessions show that neither can claim, open or post the other's upload.
- A session revoked while its action prepares writes nothing.
- A test feature with a second kind of session opens a connection, serves a frame and takes a return
  from a sign-in, in a distribution other than the standard one.
- In a real browser, a script in a frame fails to call the API and to read the page around it.
- The same press sent twice at once acts once, and a post whose answer was lost posts once after a
  restart.
- Each v1 test named above passes in its v2 form.

## Out of scope

- How a feature draws something rich inside the conversation.
- What a tap proves, and how a lock is set or opened.
- A public package of the API's types.
