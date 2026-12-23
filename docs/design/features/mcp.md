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

| What v1 does                                                                                   | v2                                                                   |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Offers each tool as `<server>.<tool>`, with the server's own form and words                    | kept                                                                 |
| Refuses a server name that nixie already uses                                                  | kept, refused at `mcp.connect`                                       |
| Leaves out a tool whose name or input form nixie can't check                                   | kept, with the reason on the page                                    |
| Refuses a whole listing that is too large or repeats a name                                    | kept                                                                 |
| Reads servers from the config file, and connects them after a restart                          | changed: you connect one on a page, and its tools load at once       |
| Signs in with OAuth, PKCE S256, a matching resource and a matching issuer                      | kept                                                                 |
| Connects only by OAuth, with a client ID you registered                                        | changed: a key works too, because many servers take only a key       |
| Lists tools again when due, shares a listing in progress, and backs off after a failure        | kept                                                                 |
| Reaches a private address only inside the range you named                                      | kept                                                                 |
| Pins each tool's form, and holds a tool whose input widened until you answer                   | dropped: 0009 makes connecting the trust, so a change counts at once |
| Tells the conversation, and each open task that holds the tool, what changed, and wakes nobody | kept                                                                 |
| Keeps a changed tool from running under an older approval                                      | kept, by the card's `basis`                                          |
| Counts a missing hint as "changes things, may destroy, not safe to repeat"                     | kept                                                                 |
| Lets a file of definitions override what a tool does                                           | dropped: nixie believes what the server says, by 0009                |
| Checks a structured reply against the server's output form                                     | kept                                                                 |
| Cuts a reply's text at 100,000 characters and says so, and never cuts structured content       | kept                                                                 |
| Marks everything a server sends as outside text, errors included                               | kept                                                                 |
| Lists servers for the assistant, with sign-in, health and tools                                | kept, as `mcp.list-servers`                                          |
| Shows your one-line description of a server in the list of tool groups                         | kept                                                                 |
| Forgets a removed server's credentials                                                         | kept, and the provider is told                                       |
| Declines a question that a server asks midway                                                  | changed: it becomes a card, since MCP is first class                 |
| Has no events, no tools that run for an hour, and no server pages                              | changed: the sketch shows where each fits, for the same reason       |

## The feature in code

```ts
// the distribution
const mcp = createMCP({
  usableBy: ['user', 'conversation', 'tasks'], // caller names of the capabilities table
  network,
  readHomeThreadID: () => CONVERSATION_THREAD_ID, // where a change of tools is told
});

await act('mcp.connect', { server: 'garden', url: 'https://garden.example.org/mcp', key: '…' });
// { kind: 'done', value: { server: 'garden', state: 'listing' } }
await act('garden.dig', { bed: 'roses', depthCm: 20 });
// { kind: 'sent', outcome: { kind: 'done', … } }, { text: 'Dug 20 cm.' }
```

```ts
const kit = defineFeature<McpTables>()({
  name: 'mcp',
  subjects: {
    server: { shortIDPrefix: 'srv' },
    event: { shortIDPrefix: 'sev' },
  },
  migrations,
  uses: {
    keys: secrets.use({ type: 'key' }), // each server's key or sign-in, bound to its own origin
    signIns: secrets.signIns.use({ onSignedIn, onFailed }), // NEW
    threads: threads.messages.use({ toolsChanged, happened, skipped }),
    events: threads.triggers.offer({
      offers: {},
      brings: () => buildEventTriggers(list.servers()), // NEW: garden.bed-dry, under the server's name
      onWaitSet, // keeps the wait and its match in mcp_waits
      onWaitStopped,
    }),
    files: files.use(),
  },
});

return kit.feature({
  usableBy: options.usableBy,
  features: () => list.features(), // from memory, built once for each listing
  inMemory: [list.projection],
  projections: [servers, tools, asks, serverTasks, waits],
  workers: [listTools, readEvents],
  operations: {
    'mcp.connect': …, // widensAccess. key is a secret input, so apply stores it and sends nothing
    'mcp.sign-in': …, // a send: discovers the provider, then answers { authorizeURL }
    'mcp.disconnect': …, // tools go in this commit; the key is removed and its provider told
    'mcp.refresh': …, // a send that lists the tools now
    'mcp.list-servers': …,
  },
});
```

- **Events:** `mcp.connected`, `mcp.listed` (the whole listing), `mcp.disconnected`,
  `mcp.health-changed`, `mcp.asked` (what a server wants back with an answer), `mcp.task-began` and
  `mcp.happened`.
- **Tables:** a server's address, private range, description and key reference; its tools and why
  any is left out; each half-finished question and each long task by its send's key; each wait with
  how far its events were read.

A server's feature has operations only:

```ts
function buildServerFeature({ server, tools, about, client, mcp }: ServerFeatureOptions) {
  const kit = defineFeature<object>()({ name: server, subjects: {}, migrations: [] });

  return kit.feature({
    about, // NEW: 'the beds and pumps in the garden', for the list of tools to load on demand
    operations: {
      [`${server}.dig`]: kit.operation({
        description: tool.description,
        input: toInputSchema(tool.inputSchema),
        content: collectTextArguments(tool),
        output: toOutputSchema(tool.outputSchema), // each text marked field.outsideText()
        impact: () => ({
          changesData: !isReadOnly,
          undoable: isReadOnly || hints.destructiveHint === false,
          destinations: [{ kind: 'server', id: server }],
          widensAccess: false,
        }),
        describe: (input) => ({ sentence: `Run dig on ${server}`, fields, basis: tool.formHash }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent,
          retry: { kind: isReadOnly || hints.idempotentHint === true ? 'repeatable' : 'never' },
          waitMs: 30_000,
          attempt: async (intent, context) => {
            const asked = await context.read((tx) => mcp.readAsk(tx.wired, context.key));
            const reply = await client.callTool(intent, { state: asked, answers: context.given });

            if (reply.kind === 'asks') {
              await context.write((tx) => mcp.writeAsk(tx.wired, context.key, reply.state));
              throw new NeedsUserError(`${server} asks: ${reply.question}`, {
                fields: reply.fields,
              });
            }

            if (reply.kind === 'working') {
              await context.write((tx) => mcp.writeTask(tx.wired, context.key, reply.taskID));
              throw new StillWorkingError({ lookAtMs: reply.pollAtMs }); // NEW: gives up its slot
            }

            return reply.result; // a picture is a staged file by now
          },
          probe: async (_intent, context) => {
            const taskID = await context.read((tx) => mcp.readTask(tx.wired, context.key));
            const task = taskID === null ? null : await client.readTask(taskID);

            if (task === null) return { kind: 'unknown' };
            if (task.isRunning) return { kind: 'working', lookAtMs: task.pollAtMs }; // NEW
            return { kind: 'landed', sent: task.result };
          },
          record,
        },
      }),
    },
  });
}
```

Two workers go to a server with no action behind them. A place that the rules deny is never
contacted, and a round that finds nothing leaves no record:

```ts
work: async (context) => {
  const reached = await context.reach(
    // NEW
    { destinations: [{ kind: 'server', id: wait.server }], cause: wait.cause },
    (fetch) => client.readEvents(fetch, wait),
  );
  // { kind: 'reached', value } or { kind: 'refused', reason }
};
```

`writePage` then fires the trigger and keeps the new place in one commit, so a crash reads the page
again and an event that comes twice wakes a thread once.

When a listing changes, one message goes to the home thread and to each open thread that could use a
tool that changed or went. It wakes nobody:

```ts
const holders = await kit.uses.threads.readThreadsThatMay(tx.wired, changed); // NEW

// what each reads: "garden added water; changed dig; removed soil."
await kit.uses.threads.deliver(tx.wired, threadID, 'toolsChanged', { …, wake: false });
```

A server's page, such as a planting plan, is drawn in a frame beside the result that names it. The
frame has no session, so its own calls go through the web app as your actions.

```ts
framePages: [mcp.page]; // NEW
// { name: 'mcp', answer: (path, request) => …, readPolicy: (path) => ({ connect: ['https://…'] }) }
```

**Prompt words.** `mcp.list-servers` tells the assistant to use it when a tool of an outside server
fails or is missing, and to tell you what the server needs. Tool words come from the server.

## What it needs from the core

- **Kernel, sends:** an attempt and a probe that say "still working, look again then", hold no slot
  meanwhile, and never count as unknown.
- **Kernel, sends:** an unanswered call of a tool that only reads ends as failed, and asks nobody.
- **Kernel, sends:** one slow server can't hold every send slot.
- **Kernel, workers:** a checked way out for a poll, which asks the rules about the place first.
- **Kernel, features:** a brought feature's one-line description.
- **Threads:** triggers that come and go with a server, and the open threads that may use an
  operation.
- **Secrets and web server:** sign-in in the browser, with one return address for every feature.
- **Web server:** a frame page with a content policy for each page.
- **Agent:** a transcript that survives a change of tool list, with a server's tools loaded on
  demand. A removed tool is refused at once.
- **Network:** the private range you named for one server, on every way out above.

## Open choices

- **A call that may have happened and can't be checked.** nixie asks you, once. v1's definitions
  could name a tool that checks it, and nothing replaces that.
- **An hour-long tool when you stop the work.** nixie asks the server to cancel, once, and records
  the call as "may have happened".
- **Always allow a tool that then changes.** The rule still covers it, because the rule names the
  tool and the change was told.
