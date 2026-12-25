# Connections, frames and sign-in returns

- **Decision records:** [0069](../../decisions/0069-operations-are-the-only-api.md)
- **Read with:** [the web server](web-server.md), which checks who is asking

Three things that a browser does with nixie aren't a plain call: a two-way connection, such as a
call's sound, a feature's page shown in a frame, and your return from another service's sign-in
page. Each has one contract here, so a feature that needs one writes no server code. A connection
opens by running an operation, so your rules cover it.

## Shape

```mermaid
flowchart LR
  page[page] -->|"GET /rpc/connect/<operation>"| run[run the operation]
  run -->|done| socket[the feature's handlers]
  run -->|anything else| closed[result, then close]
  frame[page in a frame] -->|ticket, no session| answer[the feature's page]
  provider[outside service] -->|state and code| finish["/sign-in/finish"]
  finish --> secrets
```

## Behaviours

| What v1 does                                                               | v2      | v1 test to carry across, or the reason for a change                                                                                                                                 |
| -------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Closes a locked browser's private streams                                  | kept    | `it closes a private stream at the idle deadline`                                                                                                                                   |
| Lets you mute or end a call after the browser locked by itself             | kept    | None found. The builder writes one                                                                                                                                                  |
| Opens the computer's view with a one-time ticket and the session's cookie  | changed | The connection opens by running its operation, so the rules and the record cover it, and a ticket adds nothing                                                                      |
| Serves a page in a frame by a ticket, with no session and no client header | kept    | `it serves a page by its frame ticket with no session and no client header`, `it answers 404 for a frame ticket that nobody issued`                                                 |
| Stops serving a frame when the browser locks                               | kept    | `it stops serving a full session’s frame when the browser locks`                                                                                                                    |
| Names nixie's own address in a frame's policy                              | kept    | `it names its own origin in the policy of a frame`                                                                                                                                  |
| Finishes an outside sign-in only for the session that started it, once     | kept    | `it forwards the session of the browser to the API as a bearer token`, changed for the return page to `#session.finishSignIn finishes a sign-in as the session of the %s that asks` |
| Takes a tap, or an open window, to finish the sign-in of a new connection  | changed | The action that begins the sign-in takes it, so you never come back to a prompt                                                                                                     |

## Contracts

### A two-way connection

```ts
// The calls feature. The page opens /rpc/connect/calls.listen?input={"call":"c4"}
const sound: LiveConnection = {
  operation: 'calls.listen', // runs first, as the session that asks
  maxWaitingBytes: 4 * 1024 * 1024, // about 80 seconds of sound. 1 MiB when left out
  staysWhenLocked: true,
  open: (value, socket) => joinCall(readCallID(value), socket),
};
// The page's first message → { kind: 'done', value }, the operation's result
```

```ts
// The http-surface module.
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

// What a page reads from the close. After these it stays closed: 1000 when the feature closed it,
// 4403 refused, 4423 locked, 4401 session ended, 1009 for a message past 1 MiB, and 1011 for a
// feature that failed. After 4408, for a page that fell behind, and after any other code, such as
// 1001 when nixie stops, the page opens the connection again. It also does so after a first message
// of { kind: 'stopped' }, which nixie sends when it was stopping as the operation ran. The wait
// between tries grows until a connection has stayed open for 30 seconds. The page goes on trying
// behind a lock, and ends every connection when it learns that its session ended.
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
// The http-surface module.
interface FramePage {
  name: string;
  answer: (path: string, asked: { origin: string }) => Promise<FrameAnswer | null>;
}

interface FrameAnswer {
  body: string | Uint8Array;
  mediaType: string;
  policy?: FramePolicy; // left out, the page loads nothing and runs nothing
}

// Whole origins, each checked by the server. Inline scripts and styles are allowed once policy is set.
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
GET /sign-in/return?state=s1&code=c1&iss=https%3A%2F%2Faccounts.example
303 Location: /sign-in/finish#state=s1&code=c1&iss=https%3A%2F%2Faccounts.example
Cache-Control: no-store
Referrer-Policy: no-referrer
```

```ts
// The page at /sign-in/finish clears the fragment, then calls this as its own session.
await nixie.session.finishSignIn({ state, code, error, issuer });
// → { kind: 'finished', to: '/settings/connections' } or { kind: 'refused', reason: 'not-found' }
```

[Browser sign-ins](browser-sign-ins.md) owns `FinishSignIn` and every reason it can give. The server
adds the session.

## Constraints

### Connections

- A connection opened with a cookie must come from `origin`, or from the request's own host when no
  `origin` is set. A request with no `Origin`, or from elsewhere, gets 403, and one with no session
  gets 401. Neither opens a socket.
- The server waits on `signedIn.waitForClose` first, checks the session again, and then runs the
  operation. It checks the session once more, accepts the socket, sends the result as the first
  message, and closes with 4403 after any result but `done`.
- A close that comes before the socket is accepted ends the attempt with its own code. The server
  then sends no result and calls no `open`.
- A locked session gets 4423, unless `canRunLocked` allows the operation.
- A lock closes each connection that doesn't stay. One that stays waits for the session's end alone.
- The server checks the token every `sessionRecheckMs`. An open connection counts as use only for a
  kind of session with `staysWhileOpen`.
- When `waitForClose` fails, the server closes the connection as if the browser had locked, a
  staying one excepted, and signs nobody out.
- The server pings every 30 seconds, and ends a connection that answers none for 80.
- One message holds at most 1 MiB in either direction, and so does the operation's result. A longer
  one closes the connection with 1009. A client that leaves more than `maxWaitingBytes` unread is
  cut off with 4408.
- A connection carries no action. A client that wants one calls `operations.act`.

### Frames

- A frame's page answers GET alone, and needs no client header, because a frame can't send one.
- Every private ticket ends after a short time that its feature sets, and with the session that made
  it, and is refused while that session is locked. The feature owns its tickets, and asks devices'
  `isSessionOpen`. It checks the session and uses the ticket in one write, and only then answers
  with the page.
- Every answer carries `nosniff`, `no-store` and no referrer. An HTML page carries
  `sandbox allow-scripts`, its policy starts from `default-src 'none'`, and only nixie's own pages
  may frame it.
- An answer that isn't HTML carries `default-src 'none'; sandbox` and
  `access-control-allow-origin: *`, because the frame's own origin is opaque. It is served with no
  credentials.
- The server refuses anything but a whole origin in a policy, so a page can't add a directive.
- The operation that makes a ticket marks it as secret output, so the log keeps no copy.
- A frame on nixie's own pages can show nixie alone, so a script in the frame can't move it on to
  another site's page. That page would load without the sandbox of nixie's answer.
- With no `origin` set, `asked.origin` is the scheme and host of the request.

### Sign-in returns

- The return page answers without a session and changes nothing. Only `session.finishSignIn` does,
  as the session that started the sign-in, once that session is open.
- The server logs and stores no part of the return's address.
- Each reason that secrets gives reaches the page unchanged. After `not-found`, the page says that
  the sign-in may have finished already, because a return sent twice finishes the first time.

### What arrives in the middle

| Arrives                | A connection                                                    | A return from a sign-in                                                                                                           |
| ---------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| a forget               | The feature decides. The server holds none of its words         | Secrets drops the pending sign-in with its connection                                                                             |
| a pause                | Goes on                                                         | Finishes, because you asked for it                                                                                                |
| a crash or restart     | It closes, and the page opens it again by running the operation | The state is kept, so the page can try again. When the code had already gone out, the sign-in has ended as `provider-unreachable` |
| a silent service       | A client that stops reading is cut off                          | Ends as `provider-unreachable` when the code may have left nixie, and as `try-again` when it never did                            |
| the same request twice | Two connections. The feature says which one counts              | The second answers `not-found`                                                                                                    |
| an older store         | Not touched                                                     | Not touched                                                                                                                       |

## Two cases against the contract

**A call, from start to a locked phone.** Your phone presses Answer, with a `clientActionID`. It
opens `calls.listen`, which runs as the phone's session, so a rule can refuse it and activity shows
it. The phone locks itself: the feed closes and private reads are refused, and the call goes on,
because its connection stays. You press Hang up, which a locked session of this kind may run. If you
press Lock instead, the calls feature hears of it from devices and ends the call.

**A sign-in that comes back to a locked browser.** You connect a garden service, tap, and leave for
its page. The browser locks while you type the password there. The return brings the state and the
code to `/sign-in/finish`, where the page shows the lock. You unlock, and the page finishes the
sign-in as the session that started it. No server log held the code.

## Designer's calls and assumptions

- **The return goes through a page.** The page can wait for an unlock, and a request from another
  site never finishes anything. Finishing in the return itself is one step shorter, and loses the
  code when the browser is locked or signed out.
- **The return address is new.** Someone who registered v1's address with a provider adds this one
  when they connect the account again. Keeping v1's address would name one provider in the core.
- **A file from a public package gets no cache rule here.** Wall screens keep their own.
- **Assumes browsers send `Origin` when they open a WebSocket.** The browser lane proves it in
  Chrome, and proves that Chrome sends nixie's cookie from a page on another port of the same
  machine. If a browser sends no `Origin`, its page first asks for a one-time ticket as its session.

## Accepted risks

- **A call drops when a phone reads nothing for about 80 seconds.** You hear it stop, and the page
  joins the call again.
- **A connection whose session ended while it was down learns it late.** Browsers hide the 401 of a
  refused opening, so it looks like a lost network. The page's own feed gets the same 401 once the
  page is on screen, and the page then shows the sign-in.
- **A page keeps trying a connection that can never open.** Browsers also hide the 403 of a wrong
  `origin` and the 404 of an operation with no connection. The page shows that it waits, and tries
  again every 30 seconds until you correct `origin` or reload the page.
- **A connection can end as locked in a browser that is open.** When `waitForClose` fails, the
  server closes the connection with the code of a lock, and the page leaves it closed until you
  reload.
- **A connection can look open for minutes after its network died.** The browser says nothing until
  it gives up, and what the page sends meanwhile is lost.
- **A client that was behind when its session ended still reads what was sent before the end.** That
  is at most `maxWaitingBytes` and one message, and the connection then closes.
- **A sign-in started in one browser can't finish in another.** The page says which device to use,
  and you start again there.

## Build order

1. Prove `Origin` on a WebSocket in the browser lane.
2. Build connections with one made-up feature, through a revoke and a slow client, with devices'
   `waitForClose` for the end of a session. The [browser lock](browser-lock.md) adds
   `until: 'locked'`, `canRunLocked` and the tests here that need a lock.
3. Build frames with the same feature.
4. Build the return, once secrets has `finishSignIn` and a browser can lock.

**Write these tests first,** the one with a lock when the lock is built:

- A lock that falls while a connection's operation runs closes the socket with 4423, before any
  message of the feature.
- A connection that stays goes on after an idle lock, and closes with 4401 when the session ends.
- A return finished by a session other than the one that started it answers `other-session`.

## Done when

- [ ] A test feature with a second kind of session opens a connection, serves a frame and takes a
      return from a sign-in, in a distribution other than the standard one.
- [ ] In a real browser, a script in a frame fails to call the API and to read the page around it.
- [ ] A page can tell a refused connection from a locked browser and from nixie being down.
- [ ] A frame's ticket stops working when its session is signed out.
- [ ] No log line holds a code after a finished and a refused return.
- [ ] Each v1 test named above passes in its v2 form.

## Builder decides

- How a feature makes its tickets, and how long each lasts.
- The wording of each refusal.
