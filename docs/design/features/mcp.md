# MCP servers

Connect an outside MCP server, such as one that runs a greenhouse, and the assistant can use its
tools beside nixie's own. Each connected server is a feature that this one brings while nixie runs,
so `garden.dig` meets the same rules, cards, task limits and activity as any other action.
Connecting a server means trusting it, as [decision 0009](../../decisions/0009-mcp-proxy.md) says.

```mermaid
flowchart LR
    user[You] -->|mcp.connect| mcp[MCP feature]
    mcp -->|lists tools| server[MCP server]
    mcp -->|brings| garden[Feature garden]
    assistant[The assistant] -->|garden.dig| rules[Rules]
    rules --> garden
    garden -->|a send| server
```

## Behaviours

| What v1 does                                                                                                                                                             | v2                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Offers each tool as `<server>.<tool>`, with the server's own form and words                                                                                              | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Refuses a server name that nixie already uses                                                                                                                            | kept, refused at `mcp.connect`                                                                                                                                                                                                                                                                                                                                                                                                      |
| Leaves out a tool whose name or input form nixie can't check, or that sends a hint that isn't true or false                                                              | kept, with the reason on the page                                                                                                                                                                                                                                                                                                                                                                                                   |
| Refuses a whole listing over 200 tools, 1 MiB, 20 pages or 64 KiB for one form, or with a repeated name                                                                  | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Reads servers from the config file, and connects them after a restart                                                                                                    | changed: you connect one on a page, and its tools load at once. A restart still connects each one                                                                                                                                                                                                                                                                                                                                   |
| On a new address or client ID, needs a new sign-in. On a dropped scope, discards the grant                                                                               | kept, when `mcp.connect` names a server you have                                                                                                                                                                                                                                                                                                                                                                                    |
| Signs in with OAuth, PKCE S256, a matching resource and a matching issuer                                                                                                | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Connects only by OAuth, with a client ID you registered                                                                                                                  | changed: a key works too, because many servers take only a key                                                                                                                                                                                                                                                                                                                                                                      |
| Lists tools again when due, shares a listing in progress, and gives up on one after 10 s                                                                                 | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| After a failed listing, refuses calls with "unreachable, next try 14:05", waiting 1 minute at first and an hour at most, and marks the server unhealthy after 3 failures | kept, with a separate wait for each server. A server you connect, or connect again with a new key, is listed at once, even while others fail or stay silent. A server that needs a sign-in counts as no failure                                                                                                                                                                                                                     |
| After a restart, lists a server again before its first call                                                                                                              | kept: the stored listing shows the tools, and the first call checks them                                                                                                                                                                                                                                                                                                                                                            |
| Gives a call 60 s                                                                                                                                                        | kept, unless the server says that it is still working                                                                                                                                                                                                                                                                                                                                                                               |
| Takes an https address with no user name, password, query or fragment, and reaches a private one only inside the range you named, never a loopback or link-local one     | kept, and plain http works inside that range too. The page then says first: "Anyone on your network can read this key." Changed for nixie's own machine: you can connect a server there when its origin is in `NIXIE_LOCAL_ORIGINS`. Added: nixie keeps the address and the name in its log, so it refuses an address or a name that holds the server's own key. It tells you to leave the key out, and keeps no record of that try |
| Pins each tool's form, and holds a tool whose input widened until you answer                                                                                             | dropped: 0009 makes connecting the trust, so a change counts at once                                                                                                                                                                                                                                                                                                                                                                |
| Tells the conversation, and each open task that holds the tool, what changed, and wakes nobody                                                                           | kept, and it names a new tool too, which v1 leaves out                                                                                                                                                                                                                                                                                                                                                                              |
| Asks again when a tool changed between your yes and the first attempt                                                                                                    | kept: the attempt compares the tool with the one on your card                                                                                                                                                                                                                                                                                                                                                                       |
| Counts a missing hint as "changes things and may destroy"                                                                                                                | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Never repeats a call by itself                                                                                                                                           | changed: nixie repeats a call that only reads, or that is safe to repeat, once you mark the server's hints as trusted. Otherwise it never does                                                                                                                                                                                                                                                                                      |
| Records a server's error reply as a refusal in its own words, and asks nobody                                                                                            | kept, and marked as one that may have changed something                                                                                                                                                                                                                                                                                                                                                                             |
| Lets a file of definitions override what a tool does                                                                                                                     | dropped: nixie believes what the server says, by 0009                                                                                                                                                                                                                                                                                                                                                                               |
| Checks a structured reply against the server's output form                                                                                                               | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Cuts a reply's text at 100,000 characters and says so, never cuts structured content, and counts the blocks it can't show                                                | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Shows the model the pictures in a reply                                                                                                                                  | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Marks everything a server sends as outside text, errors included                                                                                                         | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Lists servers for the assistant, with sign-in, health and tools                                                                                                          | kept, as `mcp.list-servers`                                                                                                                                                                                                                                                                                                                                                                                                         |
| Shows your one-line description of a server in the list of tool groups                                                                                                   | kept                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Forgets a removed server's credentials                                                                                                                                   | kept, and the provider is told                                                                                                                                                                                                                                                                                                                                                                                                      |
| Declines a question that a server asks midway                                                                                                                            | changed: it becomes a card, since MCP is first class                                                                                                                                                                                                                                                                                                                                                                                |
| Has no events, no tools that run for an hour, and no server pages                                                                                                        | changed: the sketch shows where each fits, for the same reason                                                                                                                                                                                                                                                                                                                                                                      |

## The feature in code

```ts
// the distribution
const mcp = createMCP({
  usableBy: ['you', 'conversation', 'tasks'], // caller names of the capabilities table
  readHomeThreadID: () => CONVERSATION_THREAD_ID, // where a change of tools is told
});

await act('mcp.connect', { server: 'garden', url: 'https://garden.example.org/mcp', key: '…' });
// { kind: 'done', value: { server: 'garden', state: 'listing' } }
await act('garden.dig', { bed: 'roses', depthCm: 20 });
// { kind: 'sent', outcome: { kind: 'done', … } }, { text: 'Dug 20 cm.' }
await act('threads.wait', {
  when: { on: 'mcp.event', match: { server: 'garden', event: 'bed-dry' } },
});
```

```ts
uses: {
  keys: secrets.use({ type: 'key' }), // each server's key, bound to its own origin
  signIns: secrets.signIns.use({ type: 'sign-in', onSignedIn, onFailed, onChanged }),
  threads: threads.messages.use({ toolsChanged }),
  events: threads.triggers.offer({ offers: { event }, checkWait, onWaitSet, onWaitStopped, readCopies }),
  files: files.use(),
},

return kit.feature({
  usableBy: options.usableBy,
  features: () => list.features(), // from memory, built once for each listing
  inMemory: [list.projection],
  projections: [servers, tools, asks, serverTasks, waits],
  workers: [listTools, readEvents, cancelTasks],
  operations,
});
```

| Operation          | Impact                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `mcp.connect`      | Widens access, with the server's origin as its contact and no send. Yours only                                                             |
| `mcp.find-sign-in` | A read and a send. It finds the server's sign-in site and keeps it. The send sets `runsWhileHeld: true`, so you can sign in during a pause |
| `mcp.sign-in`      | Widens access, with the token site as its contact. Yours only, with a tap from the last few minutes                                        |
| `mcp.refresh`      | A read and a send. It lists the tools now                                                                                                  |
| `mcp.cancel`       | A send that asks the server to end a long tool. The worker calls it, so a starter rule allows it                                           |
| `mcp.disconnect`   | Stays inside nixie. The tools go in its commit, the key is removed, and the secrets service tells the provider                             |
| `mcp.list-servers` | A read inside nixie                                                                                                                        |

- **Events:** `mcp.connected`, `mcp.sign-in-found`, `mcp.listed` (the whole listing),
  `mcp.disconnected`, `mcp.health-changed`, `mcp.asked`, `mcp.task-began`, `mcp.task-left` and
  `mcp.happened`.
- **Tables:** each server with its address, private range, key and the action that connected it; its
  tools, and why any is left out; each half-finished question and each long task by its send's key;
  each wait with how far its events were read.

A server's feature has operations only. Its name is the server's, and `about` is your line for it:

```ts
[`${server.name}.dig`]: kit.operation({
  description: tool.description,
  input: toInputSchema(tool.inputSchema),
  content: collectTextArguments(tool),
  output: toOutputSchema(tool.outputSchema), // texts are outsideText(), pictures field.file({ isShown: true })
  impact: () => ({
    changesData: !isReadOnly,
    undoable: isReadOnly, // destructiveHint: false says only that a tool adds
    widensAccess: false,
    destinations: [
      { kind: 'server', id: server.name },
      { kind: 'host', id: server.host }, // so an offered rule also says where the server is
    ],
    contacts: [toContact(server)], // the origin, with the private range you named
  }),
  describe: (input) => ({ sentence: `Run dig on ${server.name}`, fields, basis: tool.formHash }),
  apply: (tx, input) => tx.send({ input, formHash: tool.formHash }),
  send: {
    intent,
    retry: { kind: server.isHintTrusted && (isReadOnly || isIdempotent) ? 'repeatable' : 'never' },
    waitMs: 30_000,
    attempt: async (intent, context) => {
      const asked = await context.read((tx) => mcp.readAsk(tx.wired, context.key));

      // asked holds the form you were last shown, so your yes to a new form goes through
      if (tool.formHash !== (asked?.formHash ?? intent.formHash)) {
        await context.write((tx) => mcp.writeAsk(tx.wired, context.key, tool));
        throw new NeedsUserError(`${tool.name} changed since you approved this`, { fields });
      }

      const reply = await client.callTool(context.network, intent, {
        state: asked?.state,
        answers: context.given,
      });

      if (reply.kind === 'asks') {
        await context.write((tx) => mcp.writeAsk(tx.wired, context.key, tool, reply.state));
        throw new NeedsUserError(`${server.name} asks: ${reply.question}`, {
          fields: reply.fields,
          mayHaveChanged: true, // the server may have changed something before it asked
        });
      }

      if (reply.kind === 'working') {
        await context.write((tx) => mcp.writeTask(tx.wired, context.key, reply.taskID));
        throw new StillWorkingError({ lookAtMs: reply.pollAtMs });
      }

      if (reply.kind === 'error') {
        throw new SendRefusedError(reply.text, { mayHaveChanged: true }); // never tried again
      }

      return reply.result; // a picture is a staged file by now
    },
    probe: async (_intent, context) => {
      const taskID = await context.read((tx) => mcp.readTask(tx.wired, context.key));
      const task = taskID === null ? null : await client.readTask(context.network, taskID);

      if (task === null) return { kind: 'unknown' };
      if (task.isRunning) return { kind: 'working', lookAtMs: task.pollAtMs };
      return { kind: 'landed', sent: task.result };
    },
    record, // marks a long task as left when its send was abandoned
  },
}),
```

While the feature is left out of a release, its queued sends wait at the step they are at.

### Signing in

The sign-in site isn't known until the server names it, so the page runs two actions. The first
follows the server's metadata, asks `context.checkDestination` about the site it names, and keeps
the provider. The second names that site on its card. The provider it keeps always has an `issuer`,
and the action is refused when the server's metadata names none, or names one whose own address
doesn't serve that metadata. The feature never sets `namesNoIssuer`, because that would let a server
excuse itself:

```ts
'mcp.sign-in': kit.operation({
  impact: async ({ server }, tx) => ({
    ...WIDENS,
    destinations: [],
    contacts: [await readTokenOrigin(tx, server)],
  }),
  apply: async (tx, { server }) => {
    const { provider, clientID, scopes, contact, sites, oldRef } = await readFound(tx, server);

    return await kit.uses.signIns.begin(tx, {
      provider, // with its issuer, which the return must match
      client: { id: clientID },
      scopes,
      sites,
      resource: server.url,
      within: contact.within,
      returnTo: '/settings/servers',
      replaces: oldRef,
    }); // authorizeURL is a secret output
  },
}),
```

The return comes to nixie's one return address. `onSignedIn` keeps the key's reference and makes a
listing due, and `onChanged` marks the server as needing a sign-in.

### Work with no action

Both workers that look declare the places they reach. A refused place shows on the health page, and
a round that finds nothing leaves no record:

```ts
readEvents: {
  reaches: (tx) => readServers(tx), // → [{ origin, within, coveredBy: server.connectedBy }]
  runsWhileHeld: true, // events come in during a pause, and wake nobody until you resume
  backOffMs: { first: 60_000, longest: 3_600_000 },
  work: async (context) => {
    const page = await client.readEvents(context.network, wait);

    await context.write(async (tx) => {
      // fires mcp.event for each one, and keeps the new place in the same commit
      await writePage(tx, wait, page);
    });
  },
},
```

A crash reads the page again, and an event's own ID as the message key wakes a thread once.
`checkWait` refuses an event that the server doesn't list, and says which it does.

When a listing changes, each open thread that `readThreadsThatMay` names for a tool that changed or
went hears it in the same commit: "garden changed dig; removed soil." The home thread also hears of
new tools. The message wakes nobody.

### A server's page

The feature gives the web server one frame page, `mcp`, for a page such as a planting plan. It is
drawn in a frame beside the result that names it, and each answer carries its own policy, such as
the sites it may connect to. The frame has no session, so its own calls go through the web app as
your actions.

**Prompt words.** `mcp.list-servers` tells the assistant to use it when a tool of an outside server
fails or is missing, and to tell you what the server needs. Tool words come from the server.

## An hour-long tool, interrupted

`garden.survey` answers that it is still working, and the send looks again when the server says.

| Arrives                 | What happens                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| a pause                 | The looks wait until you resume. The server works on                                                                           |
| a crash                 | The next start looks at once. When it came before the task's ID was kept, nixie asks you once                                  |
| a silent server         | Five looks with no answer in a row, then nixie asks you once                                                                   |
| the same call twice     | One action under one key, so one task on the server                                                                            |
| a stop, or a forget     | The send ends as "may have happened". `record` hears, and `cancelTasks` runs `mcp.cancel` once, under a key made from the task |
| a tool that has changed | The task goes on. Only a new call compares forms                                                                               |

`cancelTasks` gives `mcp.cancel` no cause, because an action whose cause was stopped is refused. The
row it works from holds the server and the task's ID, and none of your words.

## The core designs it uses

- [Sends](../core/sends.md): still working, a question midway, lanes, and what an unanswered call
  becomes.
- [Outside access](../core/outside-access.md) and
  [background network](../core/background-network.md): contacts, the private range, `reaches` and
  `coveredBy`.
- [Kernel actions](../../architecture/actions.md): `about`, a read that records, and a worker's
  `once`.
- [Threads and triggers](../core/threads-and-triggers.md) and
  [thread steps](../core/thread-steps.md): the one trigger, and `readThreadsThatMay`.
- [Browser sign-ins](../core/browser-sign-ins.md) and [secrets](../core/secrets.md): the return, the
  renewal and the key.
- [Rules](../core/rules.md): reads that never ask, and the tap for a new connection.
- The `tool-surface` design and [pictures](../core/agent-pictures.md): tools loaded on demand, a
  changed or removed tool, and pictures in a result.
- [Web connections](../core/web-connections.md): the frame and its policy.

## Open choices

- **A call that may have happened and can't be checked.** nixie asks you, once. v1's definitions
  could name a tool that checks it, and nothing replaces that.
- **An hour-long tool when you stop the work.** nixie asks the server to cancel, once.
- **Always allow a tool that then changes.** The rule still covers it, because the rule names the
  tool and the change was told.
- **Which protocol version the port builds on.** In December 2026 the newest was 2026-07-28, which
  keeps no session, and the next was planned for 30 March 2027. The events extension was final, but
  its support in client 2.6.0 was marked experimental and hasn't been run. The pages for long tasks
  and for interactive pages don't say how stable they are. Check all of this again before the full
  design.
