# Web search and fetch

## What you get

The assistant can search the web and read public pages, so it answers from what a page says today.
Neither asks you first: your rules can deny a site or make nixie ask about it. Long pages come in
parts, and links come as short IDs, so reading costs few tokens. nixie reads each page in a sandbox
that is used once and reaches nothing.

You paste the key for web search once, in the client. The assistant has no search tool until you do.
Reading pages needs no key.

## The whole feature in code

```ts
// The assistant, in the conversation or a task
await act('web.search', { query: 'spring tide times harbour', freshness: 'week' });
// → { hits: [{ linkID: 'L1', title: 'Tide tables', url: 'https://tides.example/spring', … }] }
await act('web.fetch', { linkID: 'L1' });
// → { url, pageID: 'pag_7k', part: 1, parts: 4, text: 'High water … [L2 · harbour.example/…]' }
await act('web.fetch', { pageID: 'pag_7k', find: 'neap' }); // the part with the first match

// You, on the page
await act('web.connect', { key }); // again with another key, to replace it
await act('web.connection', {});
// → { isConnected: true, provider: 'Kagi', fingerprint: '9f31c2ab' }
await act('web.disconnect', {});
```

## What changes from v1, and why

- **The host sends each request, and the sandbox only reads what came back.** In v1 a program in the
  sandbox sends the request. A v2 sandbox has no network of its own, so each request would come back
  to the host anyway. This removes the HTTP client in the sandbox and the messages between the two
  for each redirect. Each page still gets a fresh sandbox, as
  [the decision on fetch sandboxes](../../decisions/0021-a-fresh-sandbox-per-fetch.md) says. A
  picture skips it, because the host decodes pictures in v1 too.
- **A fetch names every site that nixie knows before the call:** the one asked for, the one that
  nixie rewrites it to, and the one where a stored copy came from. When a rule would ask you about
  the site of a redirect, the fetch stops and names that site, so the assistant can fetch it
  directly, and then you get the question.

- **You connect web search in the client,** with every other key, because in v2 the secrets service
  holds each one. v1 reads the key from the config file.
- **A fetched picture is a file,** because v2 hands every picture over as one. The assistant can
  look at it again, edit it or send it.
- **A site that never answers over https fails.** It uses up the 15 seconds, and the assistant can
  ask for another page. v1 gives https a fifth of the time and then tries http. In v2 the network
  opens the connection, and it tells an attempt only that none opened.
- **You lose the final address on the line of a fetch.** After a redirect, v1's line names the page
  that nixie read. Here it names the address that was asked for, because nixie writes an action's
  words before it runs. Open the result to see where it ended.
- **A script shares the links and pages of the thread that started it.** In v1 a call from outside a
  conversation has its own, and in v2 a script acts for its thread.

Everything else stays as in v1. A builder could overlook these behaviours:

- GitHub, npm, PyPI and Wikipedia addresses are rewritten to their raw or JSON form. nixie goes back
  to the URL as given on a 404, a rate limit or a paused host.
- An `http` URL with no port is tried over https first. nixie goes back to http only when no https
  connection opened, and never once https connected and then failed.
- nixie asks for Markdown first, then HTML, then plain text, and its user agent names nixie.
- A page past the size limit comes back cut, and says so.
- One URL has one link ID in a transcript, whether a search, a page or a mail showed it. Unlike in
  v1, no number ever comes back, in any transcript. `describe`, which words a card, isn't told which
  conversation asked, so the number alone has to name the URL. An old ID that a summary carries over
  opens nothing. An ID still opens only in its own transcript.
- A page that bot protection answered says so, and is never served from the stored copies. When it
  answered with a 503, the fetch fails as for any 5xx, and the reason names the protection.
- The assistant never sees what a search costs.
- Searches stop at 200 a day, from local midnight, and a failed one counts. The refusal says when
  they start again. This holds beside the [spending](spending.md) allowance.
- A URL that you typed may hold a secret, and so may its redirects. A setting makes that cover only
  the URL itself.
- nixie fetches one page at a time.
- Every named HTML character is decoded with `entities`, the library that v1 uses, in pages and in
  search results alike.

### What shouldn't come along

- **The settings `secret_own_values` and `secret_own_value_min_chars`.** v2 scans for the secrets
  that it keeps itself, with a fixed least length of 8 characters. The setting `package_registry`
  moves to [wall screens](wall-screens.md).

- **An import of v1's stored pages and links.** A link ID lasts for one transcript, and v2's tools
  open a new one at the first turn after the move. The words that the assistant read stay in the
  history.

## The detail a builder needs

### The definition and the wiring

```ts
// modules/web-pages. NEW, because @heynixie/web is the client
export function createWeb(options: WebOptions) {
  const kit = defineFeature<WebTables>()({
    name: 'web',
    subjects: {
      page: { shortIDPrefix: 'pag', forget: 'plain' }, // one fetched page, which you can forget
      links: { shortIDPrefix: 'lnk', forget: 'plain' }, // the numbered links of one transcript
      search: { shortIDPrefix: 'sch', forget: 'never' }, // one search, for the day's count
    },
    migrations,
    uses: {
      files: files.use(), // a fetched picture is a file
      keys: secrets.use({ type: 'search-key' }),
      // the image and the limits come from options.reader, and with no reader this is left out
      readers: sandboxes.disposable({ name: 'page', image, limits, network: 'none', slots: 1 }),
    },
  });

  const feature = kit.feature({
    operations: {
      'web.fetch': fetchPage, // web_fetch
      'web.search': search, // web_search, offered once a key is set
      'web.connection': readConnection, // whether a search key is set, and its fingerprint
      'web.connect': connect, // sets the search key, or replaces it
      'web.disconnect': disconnect,
    },
    projections: [pagesProjection, linksProjection, searchDaysProjection],
  });

  return { feature, tagLinks, endTranscript, readPageText };
}

// What the app wires to other features.
interface WebPorts {
  // Turns each marked link and each URL in a text into a link ID. links holds the targets of the
  // marks that the HTML reader leaves. Null when the thread has no transcript. For mail and Google.
  tagLinks: WiredPort<
    [action: ActionOrigin, read: { text: string; links: readonly string[] }],
    string | null
  >;
  endTranscript: WiredPort<[transcriptID: string], void>;

  // For the code feature: a stored page as an input of a code run. Null when it is unknown, removed
  // or from another transcript.
  readPageText: WiredReadPort<
    [action: ActionOrigin, pageID: string],
    { subject: SubjectRef; text: string } | null
  >;
}
```

The app wires it and says who may call what:

```ts
// apps/nixie
const web = createWeb({
  clock, // for the pauses, the waits between tries and the 15 seconds
  reader, // adapters/page-reader (NEW), or null without sandboxes: each fetch then refuses and says why
  search: createKagiSearch(settings.search), // adapters/search-kagi (NEW)
  wasTyped, // threads
  readTranscript, // agent
  readZone, // threads, for the day that searches count in
  scanText: secretsService.scanText,
  scrubText: secretsService.scrubText,
  paid, // NEW, from spending
    settings, // from the settings file, as below
});

// capabilities
'web.fetch': threads, // the conversation and tasks
'web.search': threads,
'web.connection': ['you'],
'web.connect': ['you'],
'web.disconnect': ['you'],

// STARTS_LOADED gains web.fetch and web.search
// agent.onTranscriptOpened calls web.endTranscript with the transcript that ended
// the code feature takes pages: { subjectType: 'web.page', read: web.readPageText }
```

As in v1, you can set each limit in the settings file that [deployment](deployment.md) describes.
These are v1's defaults:

```yaml
web_fetch_body_bytes: 2097152 # of a page
web_fetch_image_bytes: 5242880 # of a picture
web_fetch_image_long_edge: 1568 # pixels, and a larger picture is made smaller
web_fetch_timeout_ms: 15000
web_fetch_redirects: 5
web_fetch_text_bytes: 20000 # of text in one part
web_fetch_link_path_chars: 24 # of a link's path in its tag
web_fetch_page_store_bytes: 20971520 # of pages in one transcript
web_fetch_cache_ms: 300000 # how long a stored page answers. 0 turns that off
web_fetch_backoff_ms: 30000 # the pause of a site that names no time
web_fetch_backoff_cap_ms: 300000 # the longest pause
web_fetch_backoff_wait_ms: 5000 # how long a call waits for a pause to end
web_fetch_secret_typed_url_covers: redirects # or named_url, for the URL you typed alone
search_daily_call_cap: 200
search_price_micros: 12000 # what one search costs, in millionths of a dollar
search_api_url: https://kagi.com/api/v1
```

The starter rule `allow-reads` already covers both tools at any site, so the feature adds no rule.

### web.fetch

The host sends each request and follows each redirect. A fresh sandbox then reads the page.

```ts
attempt: async (intent, context) => {
  let url = intent.url;

  for (let hops = 0; hops <= MOST_REDIRECTS; hops += 1) {
    const reply = await openPage(url, context); // our headers, and https first for an http URL
    const next = findRedirect(reply, url);

    if (next === null) {
      return readPage(reply, url, context); // text to a fresh sandbox, a picture to files
    }

    const refusal = await findHopRefusal(intent, next, context); // a secret in it, then your rules

    if (refusal !== null) {
      return refusal;
    }

    url = next;
  }

  return { kind: 'failed', reason: 'too-many-redirects' };
},
```

```ts
type FetchInput = (
  | { url: string; fresh?: boolean }
  | { linkID: string; fresh?: boolean } // L12, or the whole tag as a page showed it
  | { pageID: string } // with part or find
) & { part?: number; find?: string }; // part from 1; never both

interface Fetched {
  url: string; // where the fetch ended
  status: number;
  contentType: string | null;
  // pageID, part and text are null, and parts is 0, for a picture or a binary file such as a PDF
  pageID: string | null;
  part: number | null;
  parts: number;
  text: string | null;
  isTruncated: boolean;
  isCached: boolean;
  blocked: string | null; // which bot protection answered
  matches?: { part: number; snippet: string }[]; // up to 10, and text is the first one's part
  picture?: { fileID: string; width: number; height: number }; // field.file, with isShown
}

type FetchRefusal =
  | { kind: 'refused'; reason: string; host?: string } // a secret, a rule or a private address
  | { kind: 'unknown-id'; reason: string } // from another transcript, removed, or the wrong kind
  | { kind: 'no-part'; pageID: string; parts: number } // a fetch by URL or link ID has none yet
  | { kind: 'no-match'; pageID: string; parts: number }
  | { kind: 'paused'; host: string; untilMs: number }
  | { kind: 'failed'; reason: string };
```

- **What a rule reads:** `content` lists what rules never see. It is `[]`, so a rule can read every
  field, the URL too.
- **Checks before a card:** `check` refuses a secret in the URL, an ID it doesn't know and a missing
  part, so you never approve a call that can't work.
- **Impact:** changes nothing, and names the hosts as destinations. The contacts are the https
  origin of each, and the http one too when the URL says `http`. Reading by page ID names no site.
  `uses` is `[]`, and the price is 0.
- **Outside text:** every output field except the numbers, the flags and the page ID, and every
  refusal's `reason` and `host`, is marked `field.outsideText()`.
- **Send:** `repeatable`, `waitMs` 30 seconds, in a lane `pages` with one at a time. A slow page
  answers later, as any send does.
- **Redirects:** the attempt scans each new address for a secret, then asks `checkDestination`,
  which judges it by your rules as they stand at that moment. A refusal names the site.
- **Tries:** up to 3 inside one attempt, for a rate limit, a server error or no answer, because the
  kernel's first retry comes after 30 seconds. The attempt returns each failure as a value, so
  `record` can word it.
- **Pauses:** a host that answers 429 or 503, or sends `retry-after`, is paused for the time it
  names, or 30 seconds, and at most 5 minutes. A later answer never shortens a pause. A call waits
  up to 5 seconds for one. After a redirect, the first and the final host are both paused. An answer
  from bot protection sets no pause. Pauses live in memory, and a forget of a page clears them all.
- **Stored copy:** `apply` answers from a page fetched in the last 5 minutes, by its first or final
  URL, without a send, even while its host is paused. Only a 2xx page counts.
- **Secrets:** `check` scans with `scanText(url, { shapes: true, isAddress: true })`, unless
  `wasTyped` says that you typed the URL. The refusal names the rule and never the URL. `scrubText`
  cuts known secrets from the text, the URL and the links before nixie splits the page into parts.
- **https first:** the network throws `PlaceRefusedError` when no connection opened, and only then
  does the attempt try http.
- **Size:** the attempt reads a body as a stream, stops at the limit and sets `isTruncated`. It
  gives the network a higher `maxBytes`, because the network fails a reply that passes its own. A
  picture past its limit comes back as `isTruncated` with no picture.
- **Tags:** nixie alone writes them. A bracket in the page's own text that reads like a tag shows as
  `(`. The addresses of one text's links take at most 4 times the bytes that its text may have, as
  in v1. A link after those keeps its words and gets no ID.

### web.search

```ts
interface SearchInput {
  query: string;
  limit?: number; // 1 to 25, or 10
  sites?: string[];
  freshness?: 'day' | 'week' | 'month';
}

interface Hit {
  linkID: string; // L40, which web_fetch opens
  title: string;
  url: string;
  snippet: string | null;
  date?: string;
}

// The port that adapters/search-kagi fills.
interface SearchProvider {
  name: string; // such as Kagi, which the Web search page shows
  address: string; // the one URL that takes a search and its key
  dollars: number;

  // reach holds the network, the sealed key and the signal
  readHits: (input: SearchInput, reach: SearchReach) => Promise<Hits>;
}
```

- **Impact:** a search changes nothing, names the provider's host, has `uses: []`, and carries the
  price. `content` is `[]`, so a rule can read the query. It lists `web.searched` in `recordsUse`,
  because the count is written by a call that changes nothing.
- **Refusals:** `check` refuses with no key, the day's searches used up or no room in the allowance.
  `record` refuses with `started-afresh` when the thread opened a new transcript during the search.
  The others are the provider's `rate-limited`, `refused`, `failed` and `no-answer`. The provider's
  own words are marked as outside text.
- **Charge:** `check` looks at the day's count and calls `paid.readRoom`. `apply` counts the search
  and charges it once under the action's ID, and `record` settles. The charge stays when nixie can't
  tell whether the provider billed.
- **Send:** the search ends after 15 seconds, and `waitMs` is 20, so the end reaches the assistant.
  It gets up to 3 tries under the one charge, for a rate limit, a server error or no answer. An
  answer that nixie can't read gets no other try, because the provider may bill it. When the kernel
  sends a search again after a crash, that attempt gets 1 try.

### The search key

`web.connect` takes `{ key }` as a secret input, and `secrets.put` binds it to the provider's
address, its path included. It widens access. A second call replaces the key. `web.disconnect` takes
the tool away. A small **Web search** page in the client shows the key's fingerprint, with a form to
set or replace it and a button to remove it.

### What you see of a call

| Operation        | The card and the activity line show                                                                                               |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `web.fetch`      | the address that the call names, also when the assistant gave a link ID or a page ID. The result holds the address where it ended |
| `web.search`     | the query, and the sites and the freshness when the call names them                                                               |
| `web.connection` | whether web search is connected                                                                                                   |
| `web.connect`    | the provider that the key is for, and never the key                                                                               |
| `web.disconnect` | the provider, and that web search stops                                                                                           |

The kernel keeps words only for an action that changes data or goes outside nixie. When the
assistant reads a stored page again by its page ID, the activity line therefore has no address, and
the result that you open from it does. The kernel keeps no words of `web.connect` either, because
its input holds a secret. Its line names the operation alone.

### What nixie keeps

| Event          | Subject      | Clear                                                                             | Sealed                           |
| -------------- | ------------ | --------------------------------------------------------------------------------- | -------------------------------- |
| `web.fetched`  | `web.page`   | transcript, status, content type, bytes, `isTruncated`, fingerprints of both URLs | final URL, parts, bot protection |
| `web.linked`   | `web.links`  | transcript, first number, a fingerprint for each URL                              | the URLs, in order               |
| `web.searched` | `web.search` | local date                                                                        | none                             |

You can't forget a `web.search` record. It holds only a date, and forgetting it would give you
another search that day. You can forget the search's action, which holds the query.

Two tables, `web_pages` and `web_links`, hold the clear fields and the event that has the words. A
third, `web_search_days`, counts the searches of each day. Links have a subject of their own, so
dropping a page's words for room leaves its links working.

A fetched picture is a file whose `copies` names the fetching action, so forgetting that action
takes it. It stays when the transcript ends. `isListed: false` keeps it off your Files page.

`tagLinks` lists `web.linked` in `recordsUse`, so reading a mail may call it. `readPageText` joins
all parts of a page, with the link tags left in. Only the thread whose transcript fetched the page
gets it. The [code feature](scripts.md) passes the text to a program.

### When something ends or fails

- **A thread opens a new transcript,** such as after a summary, **Start fresh** or a forgotten
  message. `endTranscript` calls `tx.dropWords` on the old one's pages and links, which leaves past
  results readable. The intent carries the cause and the transcript, and `record` reads the
  transcript again. When it differs, nixie stores nothing, and says to fetch the page again by its
  URL.
- **You forget a message while a fetch is out.** The new transcript opens before the next request. A
  page that arrives earlier is stored, and goes when that transcript opens.
- **A transcript passes 20 MiB of pages.** `record` calls `tx.dropWords` on the oldest, and never on
  the newest. The page ID then answers that the page was removed for room.
- **You pause nixie.** A stored page still answers. A new fetch or search waits until you resume.
- **nixie crashes during a fetch.** The kernel sends it again. A search goes again too, under the
  same charge.
- **A site or the provider never answers.** The call fails and says so.

## How it's built

Nothing is built.

1. **Read a page:** port v1's `guests/fetch` as a program that takes a body, its type and its URL,
   and returns text and links. nixie copies it into each fresh sandbox, as it does the program that
   runs the model's code, in the image that `NIXIE_MODEL_IMAGE` names, so it needs no image or
   setting of its own. The port and the link marks go in a shared lib, `libs/page-text`, and the
   program and its host half in `adapters/page-reader`. [Mail](mail.md) and [Google](google.md) take
   the same port for HTML. The program strips any link mark that was already in the page. The host
   then takes only text within the limit, and only `http` and `https` links within a length and a
   count.
2. **Fetch:** the loop, the rules on redirects, secrets, pauses, rewrites, pictures, and stored
   pages with `part` and `find`. Add `readPageText`.
3. **Link IDs:** the numbering, the tags, and `tagLinks`.
4. **Search:** the adapter, the key and its page. The charge needs the port from
   [spending](spending.md).

Port the cases of these v1 tests:

- `modules/connectors/src/web/`: `build-web-fetch-tool`, `read-cached-web-fetch-page`,
  `read-link-target`, `write-web-fetch-page`, `write-link-numbers`, `write-link-tags`,
  `build-cache-url`, `remove-web-fetch-thread`
- `modules/connectors/src/page/`: `collect-page-matches`, `collect-page-parts`, `gate-page-hops`,
  `make-hop-scan`, `make-typed-exemption`, `refuse-fetch-url`, `run-page-fetch`
- `modules/connectors/src/fetch/`: `rewrite-fetch-url`, `make-fetch-backoff`
- `modules/connectors/src/search/build-search-tool` and `adapters/search-kagi/src/build-kagi-search`
- `guests/fetch/src/page/read-page.heavy`: the cases on https first, redirects, sizes and headers
- `guests/fetch/src/page/read-html` and `guests/fetch/src/utils/build-readable-text`

`bun verify` gets a `web` feature, with a scripted site and a scripted search provider:

- [ ] Connect with a key, search, and open a hit by its link ID.
- [ ] Fetch a long page, find a word in it, and open the part that holds it.
- [ ] Deny a site, then fetch a page that redirects there. The result names the site, and nothing
      reaches it.
- [ ] Press **Start fresh** after a search, then open its first link. The link ID no longer opens.
      The button is off while a turn runs, so a test covers a fresh start during a fetch.
