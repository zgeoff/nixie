# MCP servers

You connect an outside tool server that speaks the Model Context Protocol (MCP), such as one that
runs a greenhouse, and the assistant and its tasks can use its tools beside nixie's own. Your rules,
cards and activity treat `garden.dig` like any other action. Its reads never ask, and a change asks
you until a rule allows it. Connecting a server means that you trust it, so nixie believes what the
server says about each tool, and tells you when its tools change.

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
    server: { shortIDPrefix: 'mcp', forget: 'never' }, // you disconnect a server
    listing: { shortIDPrefix: 'mls', forget: 'never' }, // one for each listing
  },
  migrations: [],
  uses: {
    signIns: secrets.signIns.use<MCPScope>({ type: 'sign-in', onSignedIn, onFailed, onChanged }),
    messages: threads.messages.use({ 'tools-listed': toolsListed, 'tools-changed': toolsChanged }),
    files: files.use(), // the pictures in a reply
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
  holds and their approval cards go, and so do the host commands `mcp allow` and `mcp notices`. This
  was asked for.
- **You connect a server on its page,** and its tools load at once. v1 reads servers from the config
  file and needs a restart. In v2 the background listing stands on the action that connected the
  server. You lose the list of servers beside your other settings.
- **nixie looks for changed tools as the assistant or a task starts work,** as v1 does, but the work
  no longer waits for the server. A new tool can therefore miss the first step and come with the
  next. In v2 a background worker lists the tools, so that no step waits on the network.
- **nixie's return address for a sign-in is a new one.** Add it to the client that you registered on
  each server before you sign in there again. The server's row on the page shows it.

- **A new private range means a new sign-in too.** A sign-in is renewed only within the range that
  it began with.
- **You read every change yourself.** A line in the conversation names the tools that are new,
  changed or gone. This was asked for.

Everything else stays as in v1. These are easy to overlook:

- nixie speaks both the protocol's current form and the older one that starts with a handshake.
- nixie never repeats a call by itself, unless [your corrections](#your-corrections-to-a-tool) say
  how a repeat is safe. It never follows a redirect.
- Each server has an https address. nixie refuses a server on its own machine.
- A call whose tool changed while it waited asks you once more, with no new call by the assistant.
- A tool may take arguments that its form allows and doesn't name.
- nixie looks for changed tools when work starts and when a call needs it, and after a failed look.
- A tool with no hints counts as one that changes things and can't be undone. A tool whose hints say
  that it destroys nothing counts as undoable, so a rule can tell the two apart.
- A tool that the server dropped stays on the page, marked as gone.
- You connect a server by signing in to it. nixie takes no key.
- A change to a server keeps its tools, your rules and its place in tasks, and keeps its sign-in
  unless you change where the sign-in may go.
- A server's error reply is a refusal in the server's words, and asks you nothing.
- Your own one-line description of a server heads its tools in the assistant's list.

## How the app wires it

```ts
// The app.
const mcp = createMCP({
  usableBy: ['you', 'conversation', 'tasks'], // who may use the tools of every server
  clock: parts.clock,
    news: { threadID: CONVERSATION_THREAD_ID }, // where a change of tools is told
  returnURL: origin === null ? null : buildSignInReturnURL(origin), // shown on the page
  settings, // the three below
});

// ['server'] for a server's tool that changes something, and null for the rest. No feature calls it
mcp.readPlaceKinds(wired, 'garden.dig');

// Rules takes the kinds of place that a task may list, and server is one of them
createRules({
  /* … */
  placeKinds: ['address', 'host', 'origin', 'payment-frame', 'repository-host', 'server'],
});

// The capabilities table. A server's tools need no row, because usableBy covers them.
'mcp.connect': ['you'],
'mcp.disconnect': ['you'],
'mcp.find-sign-in': ['you'],
'mcp.sign-in': ['you'],
'mcp.list-servers': ['you', 'conversation'],
```

Starter rules: none of its own. `allow-reads` covers the tools that say they only read. To let one
server do everything without asking, you write a rule that allows the destination
`{ kind: 'server', in: ['garden'] }`.

When a task that starts later or keeps one thread names `server garden` among its `places`, your one
yes to [the task](tasks.md#your-one-yes) covers that server's tools in its list, those that change
something included. Without the place, each call that changes something asks, unless a rule of yours
allows it.

A server's tools never start loaded. The assistant finds them by search in the regular tools, and
calls them by name in `execute`. Neither way of acting needs a line for MCP.

As in v1, nixie takes none of the protocol's extras: a server can't send events, run a tool for an
hour, ask you something in the middle of a call or show a page of its own.

### Your corrections to a tool

As in v1, you can correct what a tool says of itself. You write that in the settings file that
[deployment](deployment.md) describes, beside two limits that also come from v1:

```yaml
mcp_listing_timeout_seconds: 10
mcp_result_text_chars: 100000
mcp_tool_overrides:
  garden.order-seeds:
    changes_data: true # what the tool does, in place of its hints
    undoable: false
    destinations: { email: address } # the argument that names whom it reaches, and the kind of place
    amount: total # the argument that holds what it spends
    content: [note] # the free text. Left out, each argument that can hold text
    repeat_key: requestID # an argument that nixie fills in, so that the server never acts twice
  garden.water:
    changes_data: true
    check: garden.read-log # a tool that only reads, which tells whether a lost call arrived
```

- A correction takes the place of all the tool's hints. `changes_data` is the one field it needs,
  and `undoable` is false when you leave it out.
- The recipients join the server among the destinations of the call, and the amount is its price. A
  rule for `server garden` alone then no longer covers the call, and a rule on people or on a price
  can.
- Without a correction of the amount, the price is unknown, because a server never says what a call
  costs. An allow rule that names a price then doesn't cover the call, and an ask or a deny rule
  that names one does. A rule that names no price judges the call as if it had none.
- With `repeat_key`, the assistant never sees that argument. nixie fills it with the send's key, and
  sends a lost call again for up to 24 hours.
- With `check`, nixie calls the tool it names with the same arguments after a lost call. An answer
  with content means that the call arrived, and an empty one means that it didn't, so nixie sends it
  again. An error, or an answer of pictures alone, proves nothing, and nixie asks you.
- `repeat_key` and `check` exclude each other. A repeat key can't be a recipient, an amount or a
  content argument.
- When a correction names an argument that the form lacks, or a check that the server lacks, nixie
  leaves the tool out, and the page says why.

## The detail a builder needs

### The operations

| Operation          | Input                                                                             | Output                                                                                     | Impact                                                                                                                        |
| ------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `mcp.connect`      | `server`, `url`, `about?`, `within?`, `replaces?`, `signIn: { clientID, scopes }` | `server`, and `state`: `needs-sign-in`, or `listing` after a change that keeps the sign-in | Widens access. Contacts the server's origin, with its range. Sends nothing                                                    |
| `mcp.find-sign-in` | `server`                                                                          | `site`, the host you sign in at                                                            | A read and a send to the server's origin. Uses the server, at price 0                                                         |
| `mcp.sign-in`      | `server`                                                                          | `authorizeURL`, a secret output, and `expiresAtMs`                                         | Widens access. Contacts the server's origin with its range, the token site, and the site that ends a sign-in, if there is one |
| `mcp.disconnect`   | `server`                                                                          | whether it was connected                                                                   | Changes data, can't be undone, stays inside nixie                                                                             |
| `mcp.list-servers` | nothing                                                                           | each server and `returnURL`, as below                                                      | A read inside nixie                                                                                                           |

`mcp.connect` takes these fields beside the name and the address:

- `about` is one line of 200 characters at most. It becomes the `about` of the server's feature.
- `within` is one private range, such as `192.168.1.0/24`, that the server's address may be in. It
  is refused unless it is inside `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10` or
  `fc00::/7`. The range goes with the origin in every contact, reach and sign-in of the server.
- `signIn` holds the client that you registered for nixie on the server, and what nixie may do
  there.
- `replaces: true` changes the connected server of that name. Without it, the name is taken. The
  server keeps its ID and its tools, and the next listing is compared with them, so you hear of what
  changed. A sign-in ends when the address, the client ID or the range changes, or a scope goes, and
  the server then needs you to sign in. An added scope takes effect the next time you sign in, and a
  new description changes nothing else.

`mcp.connect` refuses an address that isn't https, a taken name as `name-taken`, and a change of a
server that isn't connected as `not-connected`. `mcp.find-sign-in`, `mcp.sign-in` and
`mcp.disconnect` take the name of a connected server. The first two refuse `not-connected`.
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

  tools: { name: string; isReadOnly: boolean }[] | null; // null until the first listing
  leftOut: { name: string; reason: string }[]; // each tool that nixie can't offer
  gone: string[]; // the last 50 tools that this connection listed once and the server has dropped
}
// Each tool's name is field.outsideText().
```

### A server's tool

```ts
[`${server.name}.${tool.name}`]: kit.operation({
  description: tool.description,
  input, // the server's own form, checked before the call
  content: collectTextArguments(tool.inputSchema),
  output: z.object({
    text: field.outsideText(),
    data: toOutputSchema(tool.outputSchema), // only for a tool that lists an output form
    pictures: z.array(field.file({ isShown: true })),
  }),
  refusal: unavailable, // { kind: 'unavailable', why: 'needs-sign-in' | 'unreachable', nextTryAtMs }
  check: () => findTrouble(server), // refuses before anybody is asked to approve
  // The server is the destination, so a rule for `server garden` covers the call. Its origin and range
  // are the contact, and a block of the site catches that. A correction adds recipients.
  // uses names the server. price is null, or the amount that a correction names
  impact,
  // undoable is true for a read, and when destructiveHint is false
  describe, // basis: the server, its address and your correction
  // changed: 'tool' or 'address' when either changed since the call was made
  apply: (tx, given) => tx.send({ version, changed, input: given, actionID: tx.action.id }),
  // retry is with-key when a correction names a repeat key, and a check is the probe
  send: { intent, retry: { kind: 'never' }, waitMs: 10_000, timeLimitMs: 65_000, attempt, record },
});
```

- `version` is a digest of the server's ID, its address and the tool's whole form: its name,
  description, hints, input and output. An attempt sends nothing when the tool changed since the
  call was made, or since you let it go. It throws a `NeedsUserError` with `changed: 'nothing'`,
  which names the change and shows the arguments again. Your yes lets the call go to the tool as you
  then saw it, when its arguments fit the tool's form. When the server's address changed, or the
  arguments no longer fit, the attempt throws a `SendRefusedError` with `changed: 'nothing'` in
  place of asking. You can't approve an open card whose arguments no longer fit.
- With each listing, nixie records which listing each unchanged tool dates from, so your yes to a
  card that waited never counts for a tool that changed meanwhile. When the tool changes, nixie
  leaves the open card as it is, because a stale card would ask you once more without naming the
  change. When the address or your correction changes, the card goes stale.
- nixie keeps what an attempt asks you in `mcp.call-asked`, so your yes counts after a restart too,
  and nixie asks once about each change.
- An attempt lists the server first when no listing has worked since nixie started and the next try
  is due. So no call goes to a tool that changed while nixie was off.
- `content` names each top-level argument whose form can hold free text, inside an object, a list or
  a reference too. A rule's condition can then read the numbers, the yes-or-no arguments and the
  words that the form gives to choose from. A rule from "allow from now on" covers only calls with
  the same ones, whatever the free text is.
- nixie checks a call against the server's own form, as the server gave it, and shows the assistant
  the same form. An argument that the form allows and doesn't name goes through, and a rule reads it
  by its name, as it reads any other.
- `toOutputSchema` checks the data as `toInputSchema` checks the input, and marks the whole value
  with `field: 'outside-text'`. A script then reads the fields by name, in the server's own form.
  nixie fills in the references only in the part of the form that it checks, whose size has a limit.
  A reference inside an example could otherwise keep nixie busy for good.
- A call takes 60 seconds at most. The caller waits for 10 of them, as in v1, and hears a later
  answer as a late result. The attempt keeps the limit of 60 seconds itself with the clock, as a
  listing does with `withLimit`, over every request of the call. The send's own limit starts again
  with each byte, so a server that trickles would hold the call open. That limit is 5 seconds longer
  than the attempt's own, so the attempt ends first.
- When no answer comes, a tool that only reads fails, and one that changes things asks you once
  whether it happened. The app's `whenUnknown` already says so.
- When an answer breaks the tool's own output form, nixie gives as the reason that the tool
  answered, and quotes nothing of the answer. For a change, the attempt asks you with a
  `NeedsUserError` and `changed: 'unknown'`, and your yes ends the call as done. With a `check`,
  nixie asks only when the check proves nothing, and that card leaves out the reason.

What the call answers with:

| The server sends                               | What nixie returns                                                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| texts                                          | the texts with a blank line between, cut at `mcp_result_text_chars` with a last line that gives the whole length |
| data, from a tool that lists an output form    | `data`, checked against the form and never cut. Any texts beside it are left out, and `text` is empty            |
| data, from a tool that lists no output form    | the texts, or the data as JSON when there are none                                                               |
| each PNG, JPEG, WebP or GIF picture            | `pictures`                                                                                                       |
| any other part, or a picture nixie can't store | a last line that counts the parts left out                                                                       |
| an error                                       | a refusal with `changed: 'unknown'`                                                                              |
| data that breaks the output form               | an unknown outcome, because the server may have acted. A read fails, and a change asks you                       |
| a question for you                             | a refusal with `changed: 'unknown'`                                                                              |

The attempt stages each picture with `files.stage(picture, context)` and returns the staged IDs.
`record` saves them with the action as the first of `copies`, so forgetting the call forgets its
pictures. The action's ID comes from the intent, because `record` gets no action.

### Listing the tools

One worker, `mcp.list-tools`, lists each server on its own schedule:

- **It looks again when work starts.** The worker wakes on `threads.thread` too, which the start of
  any work writes to. A server is then due when its last listing is more than a minute old. Every
  server is due when nixie starts. A server that needs a sign-in isn't due. A listing that changed
  nothing appends nothing.
- **It goes on during a pause,** with `runsWhileHeld: 'only-a-pause'`, so a server you connect then
  still lists. In a restored store it waits until you resume.
- **It says why a tool was left out.** `buildListedTools` returns the reason for each: a name that
  the assistant can't use, a form that nixie can't check, a correction of yours that doesn't fit, or
  a hint that isn't true or false. A name is too long when `garden_dig` would pass 64 characters.
  Two tools whose names differ only in a dot, a hyphen or a capital clash, and the later one is left
  out.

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

nixie keeps the words of a server's latest listing alone. The commit that appends `mcp.listed` drops
those of the one before with `dropWords`, and disconnecting the server drops the last. Each listing
is a subject of its own for this. It also holds the names of the dropped tools, so a start opens one
listing for each server.

**When a listing fails,** the next one waits a minute, then twice as long each time, up to an hour.
Until the next try is due, `check` refuses each call of the server's tools as `unreachable` with the
time of the next try. The third failure in a row appends `mcp.health-changed`, and so does the
listing that works again, so an open page follows. After a restart the stored tools show at once,
and the first call of a server that hasn't listed yet lists it first.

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

| Event                                | Holds                                                                                                                                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcp.connected`, `mcp.changed`       | the name, address, range and description, the client ID and scopes, and the action's ID, which an import leaves empty                                                                    |
| `mcp.sign-in-found`                  | the sign-in site's addresses and issuer                                                                                                                                                  |
| `mcp.sign-in-began`, `mcp.signed-in` | the sign-in's ID and the action's ID, and then the reference of its token                                                                                                                |
| `mcp.sign-in-ended`                  | nothing                                                                                                                                                                                  |
| `mcp.listed`                         | the server's ID, every tool with its whole form, those left out with the reason, the protocol's form, the names of the dropped tools and the listing that each unchanged tool dates from |
| `mcp.call-asked`                     | the action's ID, and what nixie asked about: a changed tool, with its version, or an answer that breaks the form. Once the call ended, only the action's ID                              |
| `mcp.health-changed`                 | whether it is unhealthy, and nixie's words for why                                                                                                                                       |
| `mcp.disconnected`                   | nothing                                                                                                                                                                                  |

### The page

"Servers" is at `/servers`. It reads `mcp.list-servers` again on each `mcp.` event.

- Each server shows its name, your description, its address, how it is connected and its trouble
  with the next try. Its tools follow, each marked "only reads" or "changes things", and then those
  left out, with why, and those the server dropped.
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
| a new address or server under the same name | An approved call for the old one is refused                                                       |
| the tool changed under an approved call     | nixie asks you again before anything goes                                                         |
| a pause                                     | Calls wait, and listings go on                                                                    |
| a crash during a call                       | The same as when no answer comes                                                                  |
| a forget of a call                          | Its words and pictures go. The server keeps what it got                                           |
| a sign-in that ends mid-call                | The server refuses the call, and the next is refused before it leaves                             |

## How it's built

1. **Calls and forms.** The older protocol, `version`, `content`, output forms, pictures, the
   reasons for tools left out, and your corrections.
2. **Listing again.** The schedule, the change message, health, `check`, and `mcp.list-servers`.
3. **Signing in.** The new fields of connect, the two operations and the three hooks.
4. **The app.** The wiring above, the page, and a verify map with a stand-in server.
5. **The import.** `buildMCPImportEvents` writes an `mcp.connected` for each server that v1 has
   added, with its name, address, range, client ID and scopes. It arrives as `needs-sign-in`. Add
   nixie's new return address to the client you registered on each server, and then press "Sign in".
   v1 keeps the description only in its config file, so the import takes it from `--v1-config`.
   Without that file, you type it again under "Change". v1 keeps your corrections of a tool in its
   definitions, so the import's report prints them as `mcp_tool_overrides`, ready to paste into the
   settings file. v1 names the arguments that hold a recipient and never their kind, so the report
   leaves each kind for you to fill in.

**In CI, a stand-in server** answers in the current form and in the older one, as in v1.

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
- `declaration/`, `override/` and `call/pick-check-response`, for your corrections, the repeat key
  and the check.
- `call/build-action-connector.test.ts` and `call/pick-call-gate.test.ts`, for a tool that changed
  while a call waited, a reply that breaks the form, and a listing before the first call.
- `signin/create-sign-in.heavy.test.ts` and `signin/discover-authorization.test.ts`.
- `notice/make-tool-change-notifier.heavy.test.ts`: who hears of a change, and that nobody wakes.
- `apps/web/src/routes/settings.mcp.test.tsx`, without the cases on proposals.

New tests: a change of description keeps the tools and the sign-in; a server that trickles its reply
is cut at 60 seconds; an imported server lists its tools after a sign-in when a rule asks about its
origin; a sign-in site with no address for ending a sign-in works; a deny with `has(args.force)`
stops a call that sets it; a tool that changes while its card is open makes nixie ask once more; a
call never probes for the protocol's form.

**Journeys in `bun verify`:** open a stand-in server that is signed in already and see its tools;
ask the assistant to use one that reads, and one that asks first; change the server's tools and read
the line in the conversation; stop the server and see its trouble and the next try; disconnect. A
sign-in needs a site on https, which the test build can't have. So the test build starts with that
server and its token in the store, and the journey of connecting one stops at the sign-in form.
