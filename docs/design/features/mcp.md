# MCP servers

You connect an outside tool server that speaks the Model Context Protocol (MCP), such as one that
runs a greenhouse, and the assistant and its tasks can use its tools beside nixie's own. Your rules,
cards, task limits and activity treat `garden.dig` like any other action. Its reads never ask, and a
change asks you until a rule allows it. Connecting a server means that you trust it, so nixie
believes what the server says about each tool, and tells you when its tools change.

## The whole feature in code

```ts
// What you do on the page, and what the assistant does after it.
await you.act('mcp.connect', {
  server: 'garden',
  url: 'https://garden.example/mcp',
  signIn: { clientID: 'nixie-7f3a', scopes: ['beds'] }, // the client you registered there
});
// → { kind: 'done', value: { server: 'garden', state: 'needs-sign-in' } }
await you.act('mcp.sign-in', { server: 'garden' }); // → { authorizeURL, expiresAtMs }

await assistant.actByName('garden.dig', { bed: 'roses', depthCm: 20 });
// → asks you, then { kind: 'done', value: { text: 'Dug 20 cm.', pictures: [] } }
```

```ts
// The feature. It has no tables: it keeps the servers in memory, from its own events.
const kit = defineFeature<object>()({
  name: 'mcp',
  subjects: {
    server: { shortIDPrefix: 'mcp', neverForgotten: true }, // you disconnect a server
    listing: { shortIDPrefix: 'mls', neverForgotten: true }, // one for each listing
  },
  migrations: [],
  uses: {
    signIns: secrets.signIns.use<MCPScope>({ type: 'sign-in', onSignedIn, onFailed, onChanged }), // NEW, mcp
    messages: threads.messages.use({ 'tools-listed': toolsListed, 'tools-changed': toolsChanged }), // NEW, mcp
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

## What changes from v1, and why

- **A changed tool counts at once.** v1 stops a tool whose input grew until you accept the change.
  You trusted the server when you connected it, so nixie tells you and carries on. The pins, the
  holds and their approval cards go.
- **You connect a server on its page,** and its tools load at once. v1 reads servers from the config
  file and needs a restart. You lose the list of servers beside your other settings.
- **A call that waited while its tool changed is refused,** and the assistant makes it again. In v1
  a second card asks you, with no new call.
- **nixie looks for changed tools as the assistant or a task starts work,** as v1 does, but the work
  no longer waits for the server. A new tool can therefore miss the first step and come with the
  next. nixie looks every hour too, so you hear of a change when nothing is at work.
- **nixie's return address for a sign-in is a new one.** Add it to the client that you registered on
  each server before you sign in there again. The server's row on the page shows it.
- **A tool takes only the arguments that its form names.** You lose a tool that works only with
  arguments it doesn't name. The assistant reads that the tool takes no such argument.
- **A new private range means a new sign-in too.** A sign-in is renewed only within the range that
  it began with.

These are additions:

- **You read every change yourself.** A line in the conversation names the tools that are new,
  changed or gone.
- **A server on nixie's own machine works** when its origin is in `NIXIE_LOCAL_ORIGINS`, as a model
  at home does.

Everything else stays as in v1. These are easy to overlook:

- nixie speaks both the protocol's current form and the older one that starts with a handshake. The
  code built so far speaks only the current one, so a server that hasn't moved yet fails.
- nixie never repeats a call by itself, and never follows a redirect.
- A tool with no hints counts as one that changes things and can't be undone. A tool whose hints say
  that it destroys nothing counts as undoable, so a rule can tell the two apart.
- A tool that the server dropped stays on the page, marked as gone.
- You connect a server by signing in to it. nixie takes no key.
- A change to a server keeps its tools, your rules and its place in tasks, and keeps its sign-in
  unless the change is about where that may go.
- A server's error reply is a refusal in the server's words, and asks you nothing.
- Your own one-line description of a server heads its tools in the assistant's list.

### What shouldn't come along

- **The override files.** With one, you could correct what a tool says it does, name the arguments
  that hold a recipient or an amount, fill in a key that makes a repeat safe, or name a tool that
  checks whether a lost call arrived. A rule on the tool does the first, and nixie asks you once
  when an answer is lost. You lose a rule that reads who a server's tool writes to, or how much it
  spends.
- **The two host commands,** `mcp allow` and `mcp notices`. The first has nothing left to allow, and
  the conversation shows the changes.

## How the app wires it

```ts
// The app.
const mcp = createMCP({
  usableBy: ['you', 'conversation', 'tasks'], // who may use the tools of every server
  clock: parts.clock,
  news: { threadID: CONVERSATION_THREAD_ID }, // NEW, mcp: where a change of tools is told
  returnURL: origin === null ? null : buildSignInReturnURL(origin), // NEW, mcp: shown on the page
  limits: { listingMs: 10_000, textChars: 100_000 }, // NEW, mcp: optional, and these are the defaults
});

// NEW, mcp. For tasks: ['server'] for a server's tool that changes something, and null for the rest
mcp.readPlaceKinds(wired, 'garden.dig');

// The capabilities table. A server's tools need no row, because usableBy covers them.
'mcp.connect': ['you'],
'mcp.disconnect': ['you'],
'mcp.find-sign-in': ['you'], // NEW, mcp, as are the next two
'mcp.sign-in': ['you'],
'mcp.list-servers': ['you', 'conversation'],
```

Starter rules: none of its own. `allow-reads` covers the tools that say they only read. To let one
server do everything without asking, you write a rule that allows the destination
`{ kind: 'server', in: ['garden'] }`.

A task that starts later names `server garden` among its `places` before it may use a tool there
that changes something. Your one yes to [the task](tasks.md#your-one-yes) then covers that server's
tools in its list.

A server's tools never start loaded. The assistant finds them by search in the regular tools, and
calls them by name in `execute`. Neither way of acting needs a line for MCP.

## Choices only you can make

1. **Do the protocol's extras wait?** With them, a server could send events that wake a task, run a
   tool for an hour, ask you something in the middle of a call, or show a page of its own. Pick: all
   of them wait, and events come first after that. v1 has none of them.
2. **May CI test against the protocol project's own test server?** Pick: yes, with
   `@modelcontextprotocol/server-everything` pinned as a development dependency. A stand-in that
   nixie wrote can share nixie's own mistakes. v1 tests against a stand-in.

## The detail a builder needs

### The operations

| Operation          | Input                                                                             | Output                                                                                     | Impact                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `mcp.connect`      | `server`, `url`, `about?`, `within?`, `replaces?`, `signIn: { clientID, scopes }` | `server`, and `state`: `needs-sign-in`, or `listing` after a change that keeps the sign-in | Widens access. Contacts the server's origin, with its range. Sends nothing                                                    |
| `mcp.find-sign-in` | `server`                                                                          | `site`, the host you sign in at                                                            | A read and a send to the server's origin                                                                                      |
| `mcp.sign-in`      | `server`                                                                          | `authorizeURL`, a secret output, and `expiresAtMs`                                         | Widens access. Contacts the server's origin with its range, the token site, and the site that ends a sign-in, if there is one |
| `mcp.disconnect`   | `server`                                                                          | whether it was connected                                                                   | Changes data, can't be undone, stays inside nixie                                                                             |
| `mcp.list-servers` | nothing                                                                           | each server and `returnURL`, as below                                                      | A read inside nixie                                                                                                           |

`mcp.connect` and `mcp.disconnect` are built. `mcp.connect` gains four fields:

- `about` is one line of 200 characters at most. It becomes the `about` of the server's feature.
- `within` is one private range, such as `192.168.1.0/24`, that the server's address may be in. It
  is refused unless it is inside `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10` or
  `fc00::/7`. The range goes with the origin in every contact, reach and sign-in of the server. The
  address is https inside a range, on nixie's own machine too.
- `signIn` takes the place of `key`, which goes.
- `replaces: true` changes the connected server of that name. Without it, the name is taken. The
  server keeps its ID and its tools, and the next listing is compared with them, so you hear of what
  changed. A sign-in ends when the address, the client ID or the range changes, or a scope goes, and
  the server then needs you to sign in. An added scope takes effect the next time you sign in, and a
  new description changes nothing else.

`mcp.connect` refuses a `name-taken` and a change of a server that is `not-connected`. It also
refuses a `name-used`, which a server that you disconnected had at another address, because your
rules for that name would cover the new server. Pick another name. `mcp.find-sign-in`, `mcp.sign-in`
and `mcp.disconnect` take the name of a connected server. The first two refuse `not-connected`.
`mcp.sign-in` refuses `no-site` when no site was found, and `no-address` while nixie has no web
address of its own.

```ts
// mcp.list-servers. The page and the assistant read the same.
interface ListServersOutput {
  servers: ListedServer[];
  returnURL: string | null; // the page shows it, and it reads nothing but this operation
}

interface ListedServer {
  name: string;
  about: string | null;
  url: string;
  within: string | null;
  access: 'signed-in' | 'needs-sign-in';
  // isEnded: you were signed in before, and have to sign in again
  signIn: { clientID: string; scopes: string[]; isEnded: boolean };
  trouble: { reason: string; nextTryAtMs: number } | null; // nixie's words. null while listings work
  isUnhealthy: boolean; // the third failure in a row, until a listing works
  asksAgainAtMs: number | null; // set while nixie leaves alone a server that changed too often
  tools: { name: string; isReadOnly: boolean }[] | null; // null until the first listing
  leftOut: { name: string; reason: string }[]; // each tool that nixie can't offer
  gone: string[]; // the last 50 tools that this connection listed once and the server has dropped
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
    data: toOutputSchema(tool.outputSchema), // NEW: only for a tool that lists an output form
    pictures: z.array(field.file({ isShown: true })), // NEW
  }),
  refusal: unavailable, // NEW: { kind: 'unavailable', why: 'needs-sign-in' | 'unreachable', nextTryAtMs }
  check: () => findTrouble(server), // NEW: refuses before anybody is asked to approve
  // NEW: the server alone is the destination, so a rule for `server garden` covers the call. Its origin
  // and range are the contact, and a block of the site catches that
  impact,
  // NEW: undoable is true for a read, and when destructiveHint is false
  describe, // basis: tool.version. NEW: in place of the connection's ID
  apply: (tx, given) => tx.send({ version: tool.version, input: given, actionID: tx.action.id }), // NEW
  send: { intent, retry: { kind: 'never' }, waitMs: 65_000, timeLimitMs: 65_000, attempt, record }, // NEW: 65, not 30
});
```

- `version` is a digest of the server's ID, its address and the tool's whole form: its name,
  description, hints, input and output. A change makes an open card go stale. An attempt whose
  `version` is an older one throws a `SendRefusedError` that says the tool changed and to make the
  call again, and sends nothing.
- `content` names each top-level argument whose form can hold free text, inside an object, a list or
  a reference too. A rule's condition can then read the numbers, the yes-or-no arguments and the
  words that the form gives to choose from. A rule from "allow from now on" covers only calls with
  the same ones, whatever the free text is.
- A call with an argument that the form doesn't name is refused, because no rule could tell what it
  holds. That is so for a form that allows others outright too, and nixie shows the assistant such a
  form as one that takes only the arguments it names, with `additionalProperties: false`. When a
  branch of the form names an argument that its top doesn't, that keyword would forbid the branch's
  own arguments, so nixie leaves it out there. nixie still refuses a call with an unnamed argument.
  An argument that is an object may still hold any names inside it, and it counts as free text.
- A tool is left out when the top of its form requires an argument that the form names nowhere,
  because no call could fit.
- A tool is left out when a reference stands in place of its arguments, because the rules read the
  names of the arguments and follow no reference.
- `toOutputSchema` checks the data as `toInputSchema` checks the input, and marks the whole value
  with `field: 'outside-text'`. A script then reads the fields by name, in the server's own form.
  nixie fills in the references only in the part of the form that it checks, whose size has a limit.
  A reference inside an example could otherwise keep nixie busy for good.
- A call takes 60 seconds at most, and the caller waits for all of them. The attempt keeps this
  limit itself with the clock, as a listing does with `withLimit`, over every request of the call.
  The send's own limit starts again with each byte, so a server that trickles would hold the call
  open. That limit and the caller's wait are 5 seconds longer than the attempt's own, so the attempt
  ends first and the caller hears that no answer came.
- When no answer comes, a tool that only reads fails, and one that changes things asks you once
  whether it happened. The app's `whenUnknown` already says so.

What the call answers with:

| The server sends                               | What nixie returns                                                                                          |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| texts                                          | the texts with a blank line between, cut at 100,000 characters with a last line that gives the whole length |
| data, from a tool that lists an output form    | `data`, checked against the form and never cut. Any texts beside it are left out, and `text` is empty       |
| data, from a tool that lists no output form    | the texts, or the data as JSON when there are none, as built                                                |
| the first 20 PNG, JPEG, WebP or GIF pictures   | `pictures`                                                                                                  |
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
  assistant can't use, a form that nixie can't check, an argument that it needs and its form doesn't
  name, or a hint that isn't true or false. A name is too long when `garden_dig` would pass 64
  characters. Two tools whose names differ only in a dot, a hyphen or a capital clash, and the later
  one is left out.

**When the tools changed,** the commit that appends `mcp.listed` also delivers two messages, which
wake nobody. The first listing after you connect a server tells nobody.

| Message         | Who reads it                                                                                                | What it names                     |
| --------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `tools-listed`  | you, in the conversation (`isForUser`)                                                                      | the new, the changed and the gone |
| `tools-changed` | each open thread that `readThreadsThatMay` gives for a changed tool, the conversation's too (`isForThread`) | the changed ones                  |

The agent already tells each thread which tools came and went, so the second message leaves them
out. A message names 10 tools of each kind at most, and counts the rest.

nixie records each listing that differs from the last, up to 1 MiB, whatever order the tools come
in. A changed tool puts a line in the conversation. A change to the tools left out shows only on the
page.

**A server that keeps changing its tools** can't fill your disk, even when nobody watches:

- nixie keeps the words of a server's latest listing alone. The commit that appends `mcp.listed`
  drops those of the one before with `dropWords`, and disconnecting the server drops the last. Each
  listing is a subject of its own for this. It also holds the names of the dropped tools and the
  times that the limit below counts, so a start reads one listing for each server.
- nixie records 10 listings of a server in any 24 hours, its first among them. It then asks the
  server for its tools no more until the oldest of the 10 is a day old. The tools that nixie knows
  keep working, and the page says when nixie looks again. When you save a change to the server,
  nixie looks at once and counts from zero. Without this limit, each change would still add a line
  to the conversation and a small record to the log.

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
   `context.checkDestination`. It keeps the sign-in site's issuer and its addresses for signing in,
   for tokens and for ending a sign-in. A site may leave out the last one. It sets
   `runsWhileHeld: true`, so you can sign in during a pause.
2. `mcp.sign-in` calls `signIns.begin`, and your browser goes to the address it returns. Its
   contacts include the server's own origin and range, so once you have signed in, this action
   stands in for your answer to the listings (`coveredBy`).

```ts
await kit.uses.signIns.begin(tx, {
  provider: { authorizeURL, tokenURL, issuer, ...(revokeURL === null ? {} : { revokeURL }) },
  client: { id: server.clientID }, // you register nixie as a public client. It has no secret
  scopes: server.scopes,
  sites, // where the token may go: POST to the server's one path, as a bearer token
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
- one of its addresses isn't https, or is over 2048 characters;
- your rules keep nixie from one of the hosts, which the reason names;
- 30 seconds pass.

The feature never sets `namesNoIssuer`, because a server could then excuse itself.

- `onSignedIn` finds the server by the sign-in's ID and appends `mcp.signed-in`, which wakes the
  worker. It throws when the server is gone, so nothing is kept.
- `onChanged` with `ended` appends `mcp.sign-in-ended`. Calls are then refused as `needs-sign-in`,
  and the wait after failed listings is cleared, because the server did nothing wrong.
- `onFailed` does nothing. The return page says why.

### Events

All but `mcp.listed` are about `mcp.server`, whose ID is new when you connect a server and stays
through a change. `mcp.listed` is about `mcp.listing`, which is new each time. Everything they hold
is sealed.

| Event                                | Holds                                                                                                                                                                      |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcp.connected`, `mcp.changed`       | the name, address, range and description, the client ID and scopes, and the action's ID, which an import leaves empty                                                      |
| `mcp.sign-in-found`                  | the sign-in site's addresses and issuer                                                                                                                                    |
| `mcp.sign-in-began`, `mcp.signed-in` | the sign-in's ID and the action's ID, and then the reference of its token                                                                                                  |
| `mcp.sign-in-ended`                  | nothing                                                                                                                                                                    |
| `mcp.listed`                         | the server's ID, every tool with its whole form, those left out with the reason, the protocol's form, the names of the dropped tools and the times of the last 10 listings |
| `mcp.health-changed`                 | whether it is unhealthy, and nixie's words for why                                                                                                                         |
| `mcp.disconnected`                   | nothing                                                                                                                                                                    |

### The page

"Servers" is at `/servers`. It reads `mcp.list-servers` again on each `mcp.` event.

- Each server shows its name, your description, its address, how it is connected and its trouble
  with the next try. For a server that changed its tools too often, it says when nixie looks again.
  Its tools follow, each marked "only reads" or "changes things", and then those left out, with why,
  and those the server dropped.
- Each has "Disconnect" and "Change", which opens the form below filled in. It also has "Sign in",
  or "Sign in again" once you have signed in to it before.
- "Connect a server" asks for the name, the address, the description and the private range, and then
  for a client ID and scopes. Beside the client ID, and on the row of a server that needs a sign-in,
  it shows the return address to register, which is `returnURL`. With no return address it says that
  a sign-in needs nixie to have a web address.
- With no server, it says so and shows the form.

### What arrives in the middle

| Arrives                                     | What happens                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| you disconnect the server                   | Its tools and its token go in one commit, and the sign-in site is told. A queued call ends unsent |
| a new address or server under the same name | An approved call for the old one is refused, because the `version` differs                        |
| a pause                                     | Calls wait, and listings go on                                                                    |
| a crash during a call                       | The same as when no answer comes                                                                  |
| a forget of a call                          | Its words and pictures go. The server keeps what it got                                           |
| a sign-in that ends mid-call                | The server refuses the call, and the next is refused before it leaves                             |

## How it's built

Built: disconnecting, the first listing with its limits and waits, and a call with a text reply. A
server connects with a key today, and that goes. No app has it yet.

1. **Calls and forms.** The older protocol, `version`, `content`, output forms, pictures, and the
   reasons for tools left out.
2. **Listing again.** The schedule, the change message, health, `check`, and `mcp.list-servers`.
3. **Signing in.** The new fields of connect in place of `key`, the two operations and the three
   hooks.
4. **The app.** The wiring above, the page, and a verify map with a stand-in server.
5. **The import.** `buildMCPImportEvents` writes an `mcp.connected` for each server that v1 has
   added, with its name, address, range, client ID and scopes. It arrives as `needs-sign-in`. Add
   nixie's new return address to the client you registered on each server, and then press "Sign in".
   v1 keeps the description only in its config file, so the import takes it from `--v1-config`.
   Without that file, you type it again under "Change".

**A server that somebody else wrote, in CI.** Today that test is skipped unless a variable names a
running server, and nothing sets it. It moves to `apps/nixie/e2e/`, which runs after each merge, and
starts the server from the second choice. It lists, calls a text tool and a picture tool, and
disconnects, in the current form and in the older one. The package, at 2.5.0, serves both forms and
runs under Bun. It never changes its tools on demand, so the stand-in server covers a change of
tools.

**Tests to carry over from v1,** in `modules/mcp/src/` on v1:

- `call/build-call-outcome.test.ts`, all but the hash cases: texts, pictures, data checked against
  the output form, cuts.
- `call/run-proxied-call.heavy.test.ts`: a refusal with the next try, an ended sign-in during a
  call, a rule on a whole server, outside text in every reply.
- `health/plan-health.test.ts` and `health/create-health-tracker.heavy.test.ts`: the waits, the
  third failure, and a sign-in that counts as no failure.
- `registry/collect-string-arguments.test.ts`, for `content`.
- `name/pick-name-refusal.test.ts`, `registry/pick-form-refusal.test.ts`,
  `declaration/pick-annotation-effects.test.ts` and `listing/pick-listing-refusal.test.ts`: which
  tools and listings nixie takes, and what a hint means.
- `signin/create-sign-in.heavy.test.ts` and `signin/discover-authorization.test.ts`.
- `notice/make-tool-change-notifier.heavy.test.ts`: who hears of a change, and that nobody wakes.
- `apps/web/src/routes/settings.mcp.test.tsx`, without the cases on proposals.

New tests: a change of description keeps the tools and the sign-in; a server that trickles its reply
is cut at 60 seconds; an imported server lists its tools after a sign-in when a rule asks about its
origin; a sign-in site with no address for ending a sign-in works; a deny with `has(args.force)`
stops a call that sets it; a tool that changes while its card is open makes the card stale; a call
never probes for the protocol's form.

**Journeys in `bun verify`:** open a stand-in server that is signed in already and see its tools;
ask the assistant to use one that reads, and one that asks first; change the server's tools and read
the line in the conversation; stop the server and see its trouble and the next try; disconnect. A
sign-in needs a site on https, which the test build can't have. So the test build starts with that
server and its token in the store, and the journey of connecting one stops at the sign-in form.
