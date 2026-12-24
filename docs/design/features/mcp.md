# MCP servers

You connect an outside tool server that speaks the Model Context Protocol (MCP), such as one that
runs a greenhouse, and the assistant and its tasks can use its tools beside nixie's own. Your rules,
cards, task limits and activity treat `garden.dig` like any other action. Its reads never ask, and a
change asks you until a rule allows it. Connecting a server means that you trust it, so nixie
believes what the server says about each tool, and tells you when its tools change.

## The whole feature in code

```ts
// The app.
const mcp = createMCP({
  usableBy: ['you', 'conversation', 'tasks'], // who may use the tools of every server
  clock: parts.clock,
  news: { threadID: CONVERSATION_THREAD_ID }, // NEW, mcp: where a change of tools is told
  returnURL: origin === null ? null : buildSignInReturnURL(origin), // NEW, mcp: shown on the page
  limits: { listingMs: 10_000, textChars: 100_000 }, // NEW, mcp: optional, and these are the defaults
});

// The capabilities table. A server's tools need no row, because usableBy covers them.
'mcp.connect': ['you'],
'mcp.disconnect': ['you'],
'mcp.find-sign-in': ['you'], // NEW, mcp, as are the next two
'mcp.sign-in': ['you'],
'mcp.list-servers': ['you', 'conversation'],
```

```ts
// What you do on the page, and what the assistant does after it.
await you.act('mcp.connect', { server: 'garden', url: 'https://garden.example/mcp', key: '…' });
// → { kind: 'done', value: { server: 'garden', state: 'listing' } }

await assistant.actByName('garden.dig', { bed: 'roses', depthCm: 20 });
// → asks you, then { kind: 'done', value: { text: 'Dug 20 cm.', pictures: [] } }
```

```ts
// The feature. It has no tables: it keeps the servers in memory, from its own events.
const kit = defineFeature<object>()({
  name: 'mcp',
  subjects: { server: { shortIDPrefix: 'mcp', neverForgotten: true } }, // you disconnect a server
  migrations: [],
  uses: {
    keys: secrets.use({ type: 'key' }),
    signIns: secrets.signIns.use<MCPScope>({ type: 'sign-in', onSignedIn, onFailed, onChanged }), // NEW, mcp
    messages: threads.messages.use({ 'tools-changed': toolsChanged }), // NEW, mcp
    files: files.use(), // NEW, mcp: the pictures in a reply
  },
});

return kit.feature({
  operations: { connect, disconnect, findSignIn, signIn, listServers }, // each under its full name
  features: list.features, // one feature for each listed server, named after it: garden
  usableBy: options.usableBy,
  inMemory: [list.projection],
  workers: [listTools],
});
```

Starter rules: none of its own. `allow-reads` covers the tools that say they only read. To let one
server do everything without asking, you write a rule that allows the destination
`{ kind: 'server', in: ['garden'] }`.

A server's tools never start loaded. The assistant finds them by search in the regular tools, and
calls them by name in `execute`. Neither way of acting needs a line for MCP.

## What changes from v1, and why

- **A changed tool counts at once.** v1 stops a tool whose input grew until you accept the change.
  You trusted the server when you connected it, so nixie tells you and carries on. The pins, the
  holds and their approval cards go.
- **You hear of every change.** A line in the conversation names the tools that are new, changed or
  gone. v1 tells only the assistant, and leaves out new tools.
- **You connect a server on its page,** and its tools load at once. v1 reads servers from the config
  file and needs a restart. See the choices below.
- **A server can take a key.** v1 connects only by signing in. See the choices below.
- **A call that waited while its tool changed is refused,** and the assistant makes it again. v1
  puts a second card up.
- **nixie looks for changed tools as the assistant or a task starts work,** as v1 does, but the work
  no longer waits for the server. A new tool can therefore miss the first step and come with the
  next. nixie looks every hour too, so you hear of a change when nothing is at work.
- **A server on nixie's own machine works** when its origin is in `NIXIE_LOCAL_ORIGINS`, as a model
  at home does.

Everything else stays as in v1. These are easy to overlook:

- nixie speaks both the protocol's current form and the older one that starts with a handshake. The
  code built so far speaks only the current one, so a server that hasn't moved yet fails.
- nixie never repeats a call by itself, and never follows a redirect.
- A tool with no hints counts as one that changes things and can't be undone. A tool whose hints say
  that it destroys nothing counts as undoable, so a rule can tell the two apart.
- A tool that the server dropped stays on the page, marked as gone.
- A change of address, client or scopes keeps the server's name, your rules and its place in tasks.
- A server's error reply is a refusal in the server's words, and asks you nothing.
- Your own one-line description of a server heads its tools in the assistant's list.

### What shouldn't come along

- **The override files.** With one, you could correct what a tool says it does, name the arguments
  that hold a recipient or an amount, fill in a key that makes a repeat safe, or name a tool that
  checks whether a lost call arrived. No server has needed one so far. A rule on the tool does the
  first, and nixie asks you once when an answer is lost.
- **The two host commands,** `mcp allow` and `mcp notices`. The first has nothing left to allow, and
  the conversation shows the changes.

## Choices only you can make

1. **Does a key stay beside the sign-in?** Pick: yes. Many servers offer no sign-in, and connecting
   with a key is already built.
2. **Does the first version take on what v1 never did?** The protocol also lets a server send events
   that wake a task, run a tool for an hour, ask you something in the middle of a call, and show a
   page of its own. Pick: none of them now, because v1 works without them and each one can be added
   later without changing the rest. Events would come first, as one more trigger that a task can
   wait for.
3. **Does the config file still name servers?** Pick: no, only the page. Connecting there needs no
   restart, and two places to add a server would need a rule for which wins. What you lose is a list
   of your servers beside the rest of your deployment's settings.
4. **Which server does CI test against?** Pick: `@modelcontextprotocol/server-everything`, the
   protocol project's own test server, pinned as a development dependency. Without it, CI tests only
   against a stand-in that nixie wrote, which can share nixie's own mistakes.

## The detail a builder needs

### The operations

| Operation          | Input                                                                                                 | Output                                              | Impact                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| `mcp.connect`      | `server`, `url`, `about?`, `within?`, `replaces?`, and either `key` or `signIn: { clientID, scopes }` | `server`, and `state`: `listing` or `needs-sign-in` | Widens access. Contacts the server's origin, with its range. Sends nothing |
| `mcp.find-sign-in` | `server`                                                                                              | `site`, the host you sign in at                     | A read and a send to the server's origin                                   |
| `mcp.sign-in`      | `server`                                                                                              | `authorizeURL`, a secret output, and `expiresAtMs`  | Widens access. Contacts the token site, and the site that ends a sign-in   |
| `mcp.disconnect`   | `server`                                                                                              | whether it was connected                            | Changes data, can't be undone, stays inside nixie                          |
| `mcp.list-servers` | nothing                                                                                               | each server, as below                               | A read inside nixie                                                        |

`mcp.connect` and `mcp.disconnect` are built. `mcp.connect` gains four fields:

- `about` is one line of 200 characters at most. It becomes the `about` of the server's feature.
- `within` is one private range, such as `192.168.1.0/24`, that the server's address may be in. It
  is refused when it holds a loopback, link-local or unspecified address. The range goes with the
  origin in every contact, reach and sign-in of the server. The address stays https inside a range.
- Exactly one of `key` and `signIn` is given.
- `replaces: true` changes a connected server of that name. One commit drops the old connection with
  its key or token and keeps the new one, and the tools come back with the next listing. Rules and
  task limits name the tool, so they go on working. Without it, the name is taken.

Refusals: `name-taken` is built. `mcp.find-sign-in`, `mcp.sign-in` and `mcp.disconnect` take the
name of a connected server. The first two refuse `not-connected`, and `takes-a-key` for a server
with a key. `mcp.sign-in` refuses `no-site` when no site was found, and `no-address` while nixie has
no web address of its own.

```ts
// mcp.list-servers, for each server. The page and the assistant read the same.
interface ListedServer {
  name: string;
  about: string | null;
  url: string;
  access: 'key' | 'signed-in' | 'needs-sign-in';
  trouble: { reason: string; nextTryAtMs: number } | null; // nixie's words. null while listings work
  isUnhealthy: boolean; // the third failure in a row, until a listing works
  tools: { name: string; isReadOnly: boolean }[] | null; // null until the first listing
  leftOut: { name: string; reason: string }[]; // each tool that nixie can't offer
  gone: string[]; // each tool that this connection listed once and the server has dropped
}
// Each tool's name is field.outsideText().
```

### A server's tool

Built, apart from the lines marked `NEW`, which are all mcp's own:

```ts
[`${server.name}.${tool.name}`]: kit.operation({
  description: tool.description,
  input, // the server's own form, checked before the call
  content: collectTextArguments(tool.inputSchema), // NEW
  output: z.object({
    text: field.outsideText(),
    pictures: z.array(field.file({ isShown: true })), // NEW
  }),
  refusal: unavailable, // NEW: { kind: 'unavailable', why: 'needs-sign-in' | 'unreachable', nextTryAtMs }
  check: () => findTrouble(server), // NEW: refuses before anybody is asked to approve
  impact, // the server and its host as destinations, its origin and range as the contact.
  // NEW: undoable is true for a read, and when destructiveHint is false
  describe, // basis: tool.version. NEW: in place of the connection's ID
  apply: (tx, given) => tx.send({ version: tool.version, input: given, actionID: tx.action.id }), // NEW
  send: { intent, retry: { kind: 'never' }, waitMs: 30_000, attempt, record },
});
```

- `version` is a digest of the connection's ID and the tool's whole form: its name, description,
  hints, input and output. A change makes an open card go stale. An attempt whose `version` is an
  older one throws a `SendRefusedError` that says the tool changed and to make the call again, and
  sends nothing.
- `content` names each top-level argument whose form can hold text, inside an object, a list or a
  reference too. A rule's condition can then read the numbers and the yes-or-no arguments. With no
  `content`, every argument is hidden, and a condition such as `has(args.force)` is false when the
  argument was given.
- A call takes 60 seconds at most, and the caller waits for 30 of them. A later answer comes as a
  message.
- When no answer comes, a tool that only reads fails, and one that changes things asks you once
  whether it happened. The app's `whenUnknown` already says so.

What the call answers with:

| The server sends                               | What nixie returns                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| texts                                          | the texts with a blank line between, cut at 100,000 characters with a last line that gives the whole length |
| data, from a tool that lists an output form    | the data as JSON in `text`, checked against the form and never cut. Any texts beside it are left out        |
| data, from a tool that lists no output form    | the texts, or the data as JSON when there are none, as built                                                |
| PNG, JPEG, WebP or GIF pictures                | `pictures`                                                                                                  |
| any other part, or a picture nixie can't store | a last line that counts the parts left out                                                                  |
| an error, or data that breaks the output form  | a refusal that may have changed something                                                                   |
| a question for you                             | a refusal that may have changed something, as built                                                         |

The attempt stages each picture with `files.stage(picture, context)` and returns the staged IDs.
`record` saves them with the action as the first of `copies`, so forgetting the call forgets its
pictures. The action's ID comes from the intent, because `record` gets no action.

### Listing the tools

One worker, `mcp.list-tools`, lists each server on its own schedule. It is built for the first
listing of a server. Three things are left:

- **Look again.** The worker wakes on `threads.thread` too, which the start of any work writes to. A
  server is then due when its last listing is more than a minute old. Every server is due when nixie
  starts, and an hour after its last listing. A server that needs a sign-in isn't due. A listing
  that changed nothing appends nothing.
- **Go on during a pause,** with `runsWhileHeld: 'paused'`, so a server you connect then still
  lists. In a restored store it waits until you resume.
- **Say why a tool was left out.** `buildListedTools` returns the reason for each: a name that the
  assistant can't use, a form that nixie can't check, or a hint that isn't true or false. A name is
  too long when `garden_dig` would pass 64 characters. Two tools whose names differ only in a dot, a
  hyphen or a capital clash, and the later one is left out.

**When the tools changed,** the commit that appends `mcp.listed` also delivers `tools-changed`,
which wakes nobody. The first listing after you connect a server tells nobody.

| Who hears it                                                              | What it names                     |
| ------------------------------------------------------------------------- | --------------------------------- |
| the conversation, where you read it too                                   | the new, the changed and the gone |
| each other open thread that `readThreadsThatMay` gives for a changed tool | the changed ones                  |

A task already hears from the agent which tools came and went. The message names 10 tools of each
kind at most, and counts the rest.

**When a listing fails,** the next one waits a minute, then twice as long each time, up to an hour,
as built. Until one works, `check` refuses each call of the server's tools as `unreachable` with the
time of the next try. The third failure in a row appends `mcp.health-changed`, and so does the
listing that works again, so an open page follows. After a restart the stored tools show at once,
and a call goes out before the first listing is back.

### The two forms of the protocol

- A listing asks in the current form first. It falls back to the older form on a `4xx` other than
  `401` and `403`, or on an error reply, unless the body is one of the current form's own errors. An
  error that lists the versions a server supports, with an older one that nixie speaks among them,
  falls back too.
- The older form is `initialize`, then `notifications/initialized`, then the request, all inside one
  listing or one attempt. nixie offers `2025-11-25`, takes `2025-06-18` or `2025-03-26` in return,
  and sends the version and any `Mcp-Session-Id` with each later request. It keeps no session.
- `mcp.listed` holds the form that worked, and a call uses that one. A call is never the request
  that finds out, because a server could run it twice.
- When `initialize` fails, the call never left, so the refusal says that nothing changed.
- An older server may send requests of its own on the stream. A message with a `method` is never the
  reply, whatever its ID.

### Signing in

"Sign in" on the page runs two actions, because the server names its sign-in site only when asked.

1. `mcp.find-sign-in` sends the server a request with no token, and follows its answer to the
   server's description of itself and then to the sign-in site's. Each new host goes through
   `context.checkDestination`. It keeps the sign-in site, its three addresses and its issuer. It
   sets `runsWhileHeld: true`, so you can sign in during a pause.
2. `mcp.sign-in` calls `signIns.begin`, and your browser goes to the address it returns.

```ts
await kit.uses.signIns.begin(tx, {
  provider: { authorizeURL, tokenURL, revokeURL, issuer },
  client: { id: server.clientID }, // you register nixie as a public client. It has no secret
  scopes: server.scopes,
  sites, // the same as a key's: POST to the server's one path, as a bearer token
  resource: server.url,
  returnTo: '/servers',
  ...(server.within === null ? {} : { within: server.within }),
  ...(server.signInRef === null ? {} : { replaces: server.signInRef }),
});
```

`mcp.find-sign-in` fails, with the reason under the button, when:

- the server describes another address than its own;
- the sign-in site's description is missing or names another issuer;
- it doesn't offer PKCE with S256;
- one of its addresses isn't https.

The feature never sets `namesNoIssuer`, because a server could then excuse itself.

- `onSignedIn` finds the server by the sign-in's ID and appends `mcp.signed-in`, which wakes the
  worker. It throws when the server is gone, so nothing is kept.
- `onChanged` with `ended` appends `mcp.sign-in-ended`. Calls are then refused as `needs-sign-in`,
  and the wait after failed listings is cleared, because the server did nothing wrong.
- `onFailed` does nothing. The return page says why.

### Events

All are about `mcp.server`, whose ID is new each time you connect. Everything they hold is sealed.

| Event                                | Holds                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------- |
| `mcp.connected`                      | the name, address, range and description, and the key's reference or the client ID and scopes |
| `mcp.sign-in-found`                  | the sign-in site's addresses and issuer                                                       |
| `mcp.sign-in-began`, `mcp.signed-in` | the sign-in's ID, and then the reference of its token                                         |
| `mcp.sign-in-ended`                  | nothing                                                                                       |
| `mcp.listed`                         | every tool with its whole form, those left out with the reason, and the protocol's form       |
| `mcp.health-changed`                 | whether it is unhealthy, and nixie's words for why                                            |
| `mcp.disconnected`                   | nothing                                                                                       |

### The page

"Servers" is at `/servers`. It reads `mcp.list-servers` again on each `mcp.` event.

- Each server shows its name, your description, its address, how it is connected and its trouble
  with the next try. Its tools follow, each marked "only reads" or "changes things", and then those
  left out, with why, and those the server dropped.
- Each has "Disconnect" and "Change", which opens the form below with all but the key filled in. A
  server with a sign-in has "Sign in", or "Sign in again" once it ended.
- "Connect a server" asks for the name, the address, the description and the private range, and then
  for a key, or for a client ID and scopes. Beside the client ID it shows the return address to
  register, which is `returnURL`. With no return address it says that a sign-in needs nixie to have
  a web address.
- With no server, it says so and shows the form.

### What arrives in the middle

| Arrives                      | What happens                                                                                             |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| you disconnect the server    | Its tools and its key or token go in one commit, and the sign-in site is told. A queued call ends unsent |
| the same name, a new server  | An approved call for the old one is refused, because the `version` differs                               |
| a pause                      | Calls wait, and listings go on                                                                           |
| a crash during a call        | The same as when no answer comes                                                                         |
| a forget of a call           | Its words and pictures go. The server keeps what it got                                                  |
| a sign-in that ends mid-call | The server refuses the call, and the next is refused before it leaves                                    |

## How it's built

Built: connecting with a key, disconnecting, the first listing with its limits and waits, and a call
with a text reply. No app has it yet.

1. **Calls and forms.** The older protocol, `version`, `content`, output forms, pictures, and the
   reasons for tools left out.
2. **Listing again.** The schedule, the change message, health, `check`, and `mcp.list-servers`.
3. **Signing in.** The new fields of connect, the two operations and the three hooks.
4. **The app.** The wiring above, the page, and a verify map with a stand-in server.
5. **The import.** `buildMCPImportEvents` writes an `mcp.connected` for each server that v1 has
   added, with its name, address, range, client ID and scopes. It arrives as `needs-sign-in`, so you
   press "Sign in" once for each. The sign-in then stands in for your answer to its listings, as
   connecting does for a new server.

**A server that somebody else wrote, in CI.** Today that test is skipped unless a variable names a
running server, and nothing sets it. It moves to `apps/nixie/e2e/`, which runs after each merge, and
starts the server from the fourth choice. It lists, calls a text tool and a picture tool, and
disconnects, in the current form and in the older one. The first thing to check is that the package
serves both, and runs under Bun. When it serves only one, the stand-in server covers the other.

**Tests to carry over from v1,** in `modules/mcp/src/` on v1:

- `call/build-call-outcome.test.ts`, all but the hash cases: texts, pictures, data, cuts.
- `call/run-proxied-call.heavy.test.ts`: a refusal with the next try, an ended sign-in during a
  call, a rule on a whole server, outside text in every reply.
- `health/plan-health.test.ts` and `health/create-health-tracker.heavy.test.ts`: the waits, the
  third failure, and a sign-in that counts as no failure.
- `registry/collect-string-arguments.test.ts`, for `content`.
- `name/pick-name-refusal.test.ts`, `registry/pick-form-refusal.test.ts`,
  `declaration/pick-annotation-effects.test.ts` and `listing/pick-listing-refusal.test.ts`: which
  tools and listings nixie takes, and what a hint means.
- `listing/build-result-validator.test.ts`: data checked against the output form.
- `signin/create-sign-in.heavy.test.ts` and `signin/discover-authorization.test.ts`.
- `notice/make-tool-change-notifier.heavy.test.ts`: who hears of a change, and that nobody wakes.
- `apps/web/src/routes/settings.mcp.test.tsx`, without the cases on proposals.

New tests: a deny with `has(args.force)` stops a call that sets it; a tool that changes while its
card is open makes the card stale; a call never probes for the protocol's form.

**Journeys in `bun verify`:** connect a server with a key and see its tools; ask the assistant to
use one that reads, and one that asks first; change the server's tools and read the line in the
conversation; stop the server and see its trouble and the next try; sign in to a server, end the
sign-in there, and sign in again; disconnect.
