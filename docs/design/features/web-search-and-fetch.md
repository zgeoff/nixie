# Web search and fetch

The assistant searches the web and reads public pages, so it can answer from what a page says today.
You see which site each read goes to, and your rules decide on it. nixie parses every page in a
sandbox that is used once, so a hostile page never reaches the host.

This early sketch checks the core's contracts against a real feature, and a builder needs a full
design before starting.

```mermaid
flowchart LR
    Call["web_fetch call"] --> Impact["Impact names the hosts"] --> Rules
    Rules --> Apply{"Fresh stored page?"}
    Apply -->|yes| Result
    Apply -->|no| Attempt["Send attempt"]
    Attempt --> Guest["Fetch sandbox"]
    Guest -->|each redirect| Attempt
    Attempt --> Result
```

## Behaviours

| What v1 does                                                                                                                              | In v2                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Takes one of a URL, a link ID such as `L12`, or a stored page's ID                                                                        | Kept                                                                                                                                                     |
| Returns text in parts, with links as IDs, and finds text in a stored page with up to 10 matches                                           | Kept                                                                                                                                                     |
| Shares one sequence of link IDs between search and fetch, for one conversation session                                                    | Kept: the sequence belongs to a thread's transcript                                                                                                      |
| Reopens a page fetched in the last 5 minutes from its stored copy, unless the call asks for a fresh one                                   | Kept                                                                                                                                                     |
| Drops the oldest stored pages of a session past 20 MiB, while their links still resolve                                                   | Kept                                                                                                                                                     |
| Stores nothing when you forget the conversation during a fetch                                                                            | Kept: the forget abandons the send                                                                                                                       |
| Names the host of the URL as the destination, before any rewrite                                                                          | Changed: names every host known before the call, the rewritten one and the stored page's final one too, because a send may go only where its action said |
| Rewrites GitHub, npm, PyPI and Wikipedia addresses to their raw or JSON form, and falls back to the URL as given on a 404 or a rate limit | Kept                                                                                                                                                     |
| Refuses a site that a deny rule covers, on each redirect too                                                                              | Changed: a redirect continues only when the rules allow its host. The result names the host, so the assistant can start a new call there                 |
| Refuses a URL that holds a secret, unless you typed that URL. By default the exemption covers its redirects                               | Kept, as a feature option                                                                                                                                |
| Tries https before http, caps the body at 2 MiB, 15 seconds and 5 redirects, and refuses private addresses                                | Kept                                                                                                                                                     |
| Uses a new sandbox for each fetch, one at a time                                                                                          | Kept, by [decision 0021](../../decisions/0021-a-fresh-sandbox-per-fetch.md)                                                                              |
| Waits up to 5 seconds for a host that asked for a pause, outside the sandbox queue, and ends the call for a longer pause                  | Kept                                                                                                                                                     |
| Says which bot protection answered in place of the page, and never serves that page from the store                                        | Kept                                                                                                                                                     |
| Shows a fetched picture to the model, scaled to 1568 pixels on its long side                                                              | Kept. The picture is a file, so it can be sent, edited or looked at again                                                                                |
| Reports a page that never answers as failed                                                                                               | Kept. nixie never asks you what became of a read                                                                                                         |
| Searches with a limit, a list of sites and a freshness                                                                                    | Kept                                                                                                                                                     |
| Caps searches at 200 a day, from local midnight                                                                                           | Kept, as a feature option                                                                                                                                |
| Hides the price of a search from the model and counts it toward the task's limit                                                          | Kept                                                                                                                                                     |
| Counts a dollar limit a day and a month for search                                                                                        | Dropped: caps outside nixie cover overall spending, by [decision 0012](../../decisions/0012-spending-stop.md)                                            |
| Takes the search key from the deployment's configuration                                                                                  | Changed: you add it in the app, and the secrets service keeps it, by [decision 0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)        |

A fetch sandbox reads other documents too: the HTML of a mail, and the packages a wall screen's page
needs. Each of those features declares its own sandbox kind on the same guest image, so no feature
calls this one. Pages drawn to a picture work the same way. The feature that owns the page declares
a kind on the render image with no network, passes the page's files in, and gets back a PNG, the
addresses the page tried to reach, and the page's errors.

## The feature in code

```ts
const kit = defineFeature<WebTables>()({
  name: 'web',
  subjects: { page: { shortIDPrefix: 'pag' } },
  migrations: WEB_MIGRATIONS, // web_links, web_pages, web_search_days: IDs, counts and sizes only
  uses: {
    files: files.use(),
    keys: secrets.use({ type: 'search-key', sites: options.search.sites }),
    fetchers: sandboxes.disposable({
      name: 'fetch',
      image: options.fetchImage,
      limits: FETCH_SANDBOX_LIMITS,
      network: 'public',
      slots: 1,
    }),
  },
});

const fetchPage = kit.operation({
  toolName: 'web_fetch',
  description: 'Fetches one public web page and returns its text, with the final URL, …',
  input: webFetchInput, // { url } | { link } | { page }, with part, find and fresh
  output: z.object({
    url: z.string(),
    status: z.int(),
    contentType: z.string().nullable(),
    page: field.id('web.page').nullable(),
    part: z.int().nullable(),
    parts: z.int(),
    text: field.outsideText().nullable(),
    isTruncated: z.boolean(),
    isCached: z.boolean(),
    blocked: z.string().nullable(),
    picture: field.file({ types: ['image/*'], isShown: true }).nullable(),
    matches: z.array(z.object({ part: z.int(), snippet: field.outsideText() })).exactOptional(),
  }),
  refusal: webRefused, // { kind: 'refused' | 'failed' | 'paused', message }
  effects: ['web.read'],

  // Reading a stored page by its ID names no place.
  impact: async (input, tx) => ({
    changesData: false,
    undoable: true,
    widensAccess: false,
    destinations: (await collectHosts(tx, input)).map((id) => ({ kind: 'site', id })),
  }),
  describe: describeFetch,
  apply: async (tx, input) => {
    const transcript = await options.readTranscript(tx.wired, tx.action); // NEW
    const secret = options.scanText(input.url); // NEW

    // whether you typed the URL yourself, outside any pasted text
    const isTyped = secret !== null && (await options.wasTyped(tx.wired, tx.action, input.url)); // NEW

    if (secret !== null && !isTyped) {
      return refuse({
        kind: 'refused',
        message: 'The URL holds a secret, so nixie did not send it.',
      });
    }

    const stored = await readFreshPage(tx, transcript, input);

    return stored === null ? tx.send(toIntent(input, transcript, isTyped)) : done(stored);
  },
  send: {
    intent: fetchIntent,
    retry: { kind: 'repeatable' },
    whenUnknown: 'fail', // NEW
    waitMs: 30_000,
    atOnce: 3, // NEW: a slow site never takes every place a send can have
    attempt: async (intent, context) => {
      await waitOutPause(intent, context.signal);

      // Only an attempt can open a kind that reaches the network.
      await using fetcher = await kit.uses.fetchers.open({ attempt: context }); // NEW

      const reply = await runFetchGuest(fetcher, intent, {
        // The guest asks before it resolves each redirect.
        onHop: (url) => context.checkDestination({ kind: 'site', id: new URL(url).hostname }),
      });

      return reply.kind === 'image'
        ? { ...reply, picture: await kit.uses.files.stage(toPictureFile(reply), context) }
        : reply;
    },
    record: writeFetched,
  },
});
```

An attempt turns a site's refusal, its silence and a pause into a value, and `record` returns the
refusal for it. An attempt cut off by a restart runs again.

`record` appends `web.fetched` on a new `web.page`, with the parts and the links in the sealed
payload. It saves a picture as a file that copies the page. When a transcript's pages pass 20 MiB,
it takes the words of the oldest one away with `tx.expire(page)`, // NEW which leaves the results
that quote the page alone. Forgetting a page is different: it erases those results too.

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
  impact: () => ({
    changesData: false,
    undoable: true,
    widensAccess: false,
    destinations: [{ kind: 'site', id: options.search.host }],
    price: options.search.price,
  }),
  describe: describeSearch,

  // Refuses past the day's cap, and counts the call in the same transaction.
  apply: writeSearchQueued,
  send: {
    intent: searchIntent,
    retry: { kind: 'repeatable' },
    whenUnknown: 'fail', // NEW
    waitMs: 15_000,
    attempt: (intent, context) =>
      options.search.readHits(intent, {
        fetch: context.fetch, // NEW: reaches only the places the action named
        secret: kit.uses.keys.seal(intent.keyRef),
        signal: context.signal,
      }),

    // The price counts toward the task that asked, and no result shows it to the model.
    record: async (tx, _intent, outcome) =>
      done(await writeHits(tx, outcome), { cost: options.search.price }), // NEW
  },
});
```

A search answer that isn't a failure costs its price, even when the transcript ended before nixie
kept the hits. The other operations are `web.set-search-key`, whose impact widens access, and
`web.forget-page`. The feature offers no trigger.

## What it needs from the core

- **Kernel, sends:** the network, and any sandbox kind with a network, open only to an attempt, and
  the attempt's `fetch` reaches only the named places and those the rules allowed on the way.
- **Kernel, sends:** a send can say that an unknown outcome is a failure, so a read never becomes a
  question to you.
- **Kernel, sends:** a send can limit how many of its attempts are out at once.
- **Kernel, actions:** a result can carry what it cost, which tasks count and the model never sees.
- **Kernel, events:** a feature can drop the words of its own old event without a forget.
- **Agent:** a feature can read which transcript an action was made in, or null when there is none.
- **Threads:** a feature can ask whether you typed a text in the thread, outside pasted text.
- **Secrets:** a scan that finds a known value, or the shape of a key, in a text.
- **Files:** a shown picture reaches the model scaled down, while the file keeps its full size.
- **Sandboxes:** the guests that parse a page and draw one are images that any feature can name.

## Open choices

None. The owner's decisions and v1 answer each one.
