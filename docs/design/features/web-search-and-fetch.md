# Web search and fetch

The assistant searches the web and reads public pages, so it can answer from what a page says today.
You see which site each read goes to, and your rules decide on it. nixie parses every page in a
sandbox that is used once, so a hostile page never reaches the host.

This early sketch checks the core's contracts against a real feature, and a builder needs a full
design before starting.

## Behaviours

| What v1 does                                                                                                                                                      | In v2                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Takes one of a URL, a link ID such as `L12`, or a stored page's ID                                                                                                | Kept                                                                                                                                                     |
| Returns text in parts, with links as IDs, and finds text in a stored page with up to 10 matches                                                                   | Kept                                                                                                                                                     |
| Shares one sequence of link IDs between search and fetch, for one conversation session                                                                            | Kept: the sequence belongs to a thread's transcript                                                                                                      |
| Reopens a page fetched in the last 5 minutes from its stored copy, unless the call asks for a fresh one                                                           | Kept                                                                                                                                                     |
| Drops the oldest stored pages of a session past 20 MiB, never the newest one, while their links still resolve                                                     | Kept                                                                                                                                                     |
| Deletes the pages of a session that ended                                                                                                                         | Kept, when the thread opens a new transcript                                                                                                             |
| Keys the links and pages of a call outside any conversation session by its run                                                                                    | Kept: they belong to the thread that asked, such as a script                                                                                             |
| Stores nothing when you forget the conversation during a fetch                                                                                                    | Kept: a queued fetch is dropped. One already out runs to its end, and `record` keeps nothing                                                             |
| Names the host of the URL as the destination, before any rewrite. Also checks the final address of a stored page                                                  | Changed: names every site known before the call, the rewritten one and the stored page's final one too, because a send may go only where its action said |
| Rewrites GitHub, npm, PyPI and Wikipedia addresses to their raw or JSON form. Falls back to the URL as given on a 404, a rate limit or a paused host              | Kept                                                                                                                                                     |
| Refuses a site that a deny rule covers, on each redirect too                                                                                                      | Changed: a redirect continues only when the rules allow its host. The result names the host, so the assistant can start a new call there                 |
| Fetches and searches without asking, at any site that no deny rule covers                                                                                         | Kept: the starter rules allow both effects with no limit on destinations                                                                                 |
| Refuses a URL that holds a secret, in a link and on each redirect too, unless you typed the first URL. By default the exemption covers its redirects              | Kept, as a feature option                                                                                                                                |
| Cuts known secrets from a page's text, address and links before it stores them                                                                                    | Kept                                                                                                                                                     |
| Tries https before http, caps the body at 2 MiB, 15 seconds and 5 redirects, and refuses private addresses                                                        | Kept                                                                                                                                                     |
| Uses a new sandbox for each fetch, one at a time. Answers before the sandbox is destroyed, and removes any that a crash left                                      | Kept, by [decision 0021](../../decisions/0021-a-fresh-sandbox-per-fetch.md)                                                                              |
| Waits up to 5 seconds for a host that asked for a pause, outside the sandbox queue, and ends the call for a longer pause                                          | Kept                                                                                                                                                     |
| Keeps a host's pause for the time it named, or 30 seconds, and at most 5 minutes. A later reply never shortens it, and a restart or a forgotten session clears it | Kept                                                                                                                                                     |
| Answers from a stored page while its host is paused                                                                                                               | Kept                                                                                                                                                     |
| Tries a rate limit or a server error again within the call, up to 3 attempts in all                                                                               | Kept, inside one attempt of the send                                                                                                                     |
| Says which bot protection answered in place of the page, and never serves that page from the store                                                                | Kept                                                                                                                                                     |
| Shows a fetched picture to the model, scaled to 1568 pixels on its long side, and refuses one past 25 million pixels                                              | Kept. The picture is a file, so it can be sent, edited or looked at again                                                                                |
| Reports a page that never answers as failed                                                                                                                       | Kept. The attempt has its own limit of 15 seconds, and reports the silence as its answer                                                                 |
| Starts nothing while you pause nixie                                                                                                                              | Kept: the call hears at once that a pause holds it, and the page comes once you resume                                                                   |
| Searches with a limit, a list of sites and a freshness. A hit has a date when the provider gives one                                                              | Kept                                                                                                                                                     |
| Caps searches at 200 a day, from local midnight, counted before the call, so a failed one counts                                                                  | Kept, as a feature option                                                                                                                                |
| Hides the price of a search from the model and counts it toward the task's limit, even when a forget ends the session first                                       | Kept: the price is charged through a port, and no result holds it                                                                                        |
| Counts a dollar limit a day and a month for search                                                                                                                | Kept, by [spending](spending.md)                                                                                                                         |
| Takes the search key from the deployment's configuration                                                                                                          | Changed: you add it in the app, and the secrets service keeps it, by [decision 0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)        |

A fetch sandbox reads other documents too: the HTML of a mail, the packages a wall screen's page
needs, a skill's file at a public address. Each of those features declares its own sandbox kind on
the same guest image, so no feature calls this one. Pages drawn to a picture work the same way, on
the render image.

## The feature in code

```ts
const kit = defineFeature<WebTables>()({
  name: 'web',
  subjects: { page: { shortIDPrefix: 'pag' } },
  migrations: WEB_MIGRATIONS, // web_links, web_pages, web_ended, web_search_days: no words
  uses: {
    files: files.use(),
    keys: secrets.use({ type: 'search-key' }),
    fetchers: sandboxes.disposable({
      name: 'fetch',
      image: options.fetchImage,
      limits: FETCH_SANDBOX_LIMITS,
      slots: 1,
      network: 'none',
      // The guest's one request comes back here, and leaves through the attempt's network.
      answer: (_key, request, opened) =>
        fetchForGuest(request, opened.network, { maxBytes: 2 * MIB }),
    }),
  },
});

// Ports the feature declares. The distribution fits them to threads, the agent, secrets and spending.
interface WebPorts {
  wasTyped: WiredReadPort<[action: ActionOrigin, text: string], boolean>;
  readTranscript: WiredReadPort<[action: ActionOrigin], TranscriptRef | null>;
  scanText: (
    text: string,
    options: { shapes: boolean; isAddress: boolean },
  ) => { rule: string } | null;
  paid: PaidPort;
}
```

```ts
const fetchPage = kit.operation({
  toolName: 'web_fetch',
  description: 'Fetches one public web page and returns its text, with the final URL, …',
  input: webFetchInput, // { url } | { link } | { page }, with part, find and fresh
  output: webFetched, // url, status, page, part, parts, text, isTruncated, isCached, blocked,
  // matches, and picture: field.file({ types: ['image/*'], isShown: true })
  refusal: webRefused, // { kind: 'refused' | 'failed' | 'paused', message }
  effects: ['web.read'],
  recordsUse: ['web.fetched'],

  // The URL is a place, and the rules judge it as one. Reading a stored page by its ID names none.
  content: [],
  impact: async (input, tx) => {
    const address = await readAddress(tx, input); // a link or a page as its URLs

    return {
      changesData: false,
      undoable: true,
      widensAccess: false,
      destinations: address.hosts.map((id) => ({ kind: 'host', id })),
      contacts: address.origins, // the https origin of each, and the http one when the URL says http
    };
  },
  describe: describeFetch,
  apply: async (tx, input) => {
    const address = await readAddress(tx, input);

    // whether you typed the URL yourself, outside any pasted text
    const isTyped = await ports.wasTyped(tx.wired, tx.action, address.url);

    const scan = { shapes: true, isAddress: true };

    if (!isTyped && address.all.some((url) => ports.scanText(url, scan) !== null)) {
      return refuse({
        kind: 'refused',
        message: 'The URL holds a secret, so nixie did not send it.',
      });
    }

    // the transcript that asked, or else the last thread in the cause
    const owner = await readLinkOwner(tx, ports);
    const stored = await readFreshPage(tx, owner, input);

    return stored === null ? tx.send(toIntent(address, owner, isTyped)) : done(stored);
  },
  send: {
    intent: fetchIntent,
    retry: { kind: 'repeatable' },
    waitMs: 30_000,
    timeLimitMs: 180_000, // it may wait for the one sandbox
    lane: () => ({ name: 'pages', atOnce: 3 }),
    attempt: async (intent, context) => {
      await waitOutPause(intent, context.signal);

      // No await using: the service destroys it once the attempt has answered.
      const fetcher = await kit.uses.fetchers.open({ attempt: context });
      let reply = await runFetchGuest(fetcher, intent.url);

      // The network follows no redirect, so the attempt rules on each one, up to 5.
      while (reply.kind === 'moved') {
        const refusal = await findHopRefusal(intent, reply, context.checkDestination);

        if (refusal !== null) {
          return refusal;
        }

        reply = await runFetchGuest(fetcher, reply.location);
      }

      return reply.kind === 'image'
        ? { ...reply, picture: await kit.uses.files.stage(toPictureFile(reply), context) }
        : reply;
    },
    record: writeFetched,
  },
});
```

`findHopRefusal` scans the new address, unless you typed the first one, and then calls
`checkDestination`. An attempt turns a site's refusal, its silence and a place that the network
refuses into a value, and `record` returns the refusal for it. An attempt cut off by a restart runs
again. A fetch that waits for the one sandbox can pass `waitMs`, and the assistant hears the result
later.

`record` appends `web.fetched` on a new `web.page`, with the parts and the links in the sealed
payload. It saves a picture as a file that copies the page. When a transcript's pages pass 20 MiB,
it calls `tx.dropWords(page)` on the oldest, which leaves the results that quote the page alone. The
page keeps its row, and says that its words were removed for room.

The distribution calls the feature's `endTranscript` port from the agent's `onTranscriptOpened`. It
drops the ended transcript's pages and links, and notes its ID in `web_ended`. `record` looks there
first, so a fetch that was out when you forgot the conversation stores nothing.

```ts
const search = kit.operation({
  toolName: 'web_search',
  description:
    'Searches the web and returns hits, each with its link ID, title, url and snippet, …',
  input: webSearchInput, // { query, limit, sites, freshness }
  content: ['query'],
  output: z.object({ hits: z.array(searchHit) }),
  refusal: webRefused,
  effects: ['web.search'],
  recordsUse: ['web.searched', 'web.linked'], // the day's count, and the links of the hits
  check: checkRoom, // the day's cap, then paid.readRoom, so a call with no room is never made
  impact: () => ({
    changesData: false,
    undoable: true,
    widensAccess: false,
    destinations: [{ kind: 'host', id: options.search.host }],
    price: options.search.price,
  }),
  describe: describeSearch,

  // Counts the call, then charges it under the action's ID, and refuses when either has no room.
  apply: writeSearchQueued,
  send: {
    intent: searchIntent,
    retry: { kind: 'repeatable' },
    waitMs: 15_000,
    attempt: (intent, context) =>
      options.search.readHits(intent, {
        network: context.network,
        secret: kit.uses.keys.seal(intent.keyRef),
        signal: context.signal,
      }),
    record: async (tx, intent, outcome) => {
      await ports.paid.settle(tx.wired, intent.chargeKey, toBilled(outcome));

      return done(await writeHits(tx, intent, outcome));
    },
  },
});
```

`apply` makes the charge through `paid`. The action stays a read, because `paid` names the events
that it writes.

Mail and other features turn the links in their own texts into the same link IDs, through a port:

```ts
// The text with each link as an ID that web_fetch opens, from the sequence of the thread that asked.
export const tagLinks = kit.port(
  (tx, action: ActionOrigin, text: string): Promise<string> => writeLinks(tx, action, text),
  { recordsUse: ['web.linked'] }, // so a read, such as mail.read, may call it
);
```

A search that may have been answered keeps its charge, even when the transcript ended before nixie
kept the hits. The other operations are `web.set-search-key`, whose impact widens access, and
`web.forget-page`. The feature offers no trigger. The starter rule that lets every read go covers
both tools at any place, so neither asks until you write a deny.

## The core designs it uses

- [Sends](../core/sends.md) and [outside access](../core/outside-access.md): the attempt, its lane
  and its network, and `checkDestination` for a redirect.
- [A sandbox's network](../../architecture/sandbox-network.md): `open` for an attempt, and `answer`.
- [Kernel actions](../../architecture/actions.md): a read that records its own use.
- [Events and forgetting](../core/events-and-forgetting.md): `dropWords`.
- [Asks and reads](../../architecture/asks-and-reads.md): `readTranscript` and `onTranscriptOpened`.
- [Thread steps](../core/thread-steps.md): `wasTyped`.
- [Secrets](../core/secrets.md): the search key and `scanText`.
- [Files](../core/files.md) and [pictures for the model](../core/agent-pictures.md): the fetched
  picture.
- [Rules](../core/rules.md): the starter rule for reads.
