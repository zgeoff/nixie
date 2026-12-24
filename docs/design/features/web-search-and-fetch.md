# Web search and fetch

## What you get

The assistant can search the web and read public pages, so it answers from what a page says today.
Neither asks you first: your rules can deny a site or make nixie ask about it. Long pages come in
parts, and links come as short IDs, so reading costs few tokens. nixie reads each page in a sandbox
that is used once and reaches nothing.

You paste the key for web search once, in the client. The assistant has no search tool until you do.
Reading pages needs no key.

## The whole feature

```ts
// modules/web (NEW)
const kit = defineFeature<WebTables>()({
  name: 'web',
  subjects: {
    page: { shortIDPrefix: 'pag' }, // one fetched page, which you can forget
    links: { shortIDPrefix: 'lnk' }, // the numbered links of one transcript
  },
  migrations,
  uses: {
    files: files.use(), // a fetched picture is a file
    keys: secrets.use({ type: 'search-key' }),
    readers: sandboxes.disposable({ name: 'page', image, limits, network: 'none', slots: 1 }),
  },
});

export const web = kit.feature({
  operations: {
    'web.fetch': fetchPage, // web_fetch
    'web.search': search, // web_search, offered once a key is set
    'web.search-key': readSearchKey, // whether one is set, and its fingerprint
    'web.set-search-key': setSearchKey,
    'web.remove-search-key': removeSearchKey,
  },
  projections: [pagesProjection, linksProjection, searchDaysProjection],
});

// For the distribution to wire.
export const tagLinks: WiredPort<[action: ActionOrigin, text: string], string>; // for mail
export const endTranscript: WiredPort<[transcriptID: string], void>;

// For the code feature: a stored page as an input of a code run. Null when it is unknown, removed or
// from another transcript.
export const readPageText: WiredReadPort<
  [action: ActionOrigin, pageID: string],
  { subject: SubjectRef; text: string; isPrivate: false } | null
>;
```

The host sends each request and follows each redirect. A fresh sandbox then reads the page.

```ts
attempt: async (intent, context) => {
  let url = intent.url;

  for (let hops = 0; hops <= MOST_REDIRECTS; hops += 1) {
    const reply = await context.network.fetch(url, { maxBytes: PAGE_BYTES });
    const next = findRedirect(reply, url);

    if (next === null) {
      return readPage(reply, url, context); // text in a fresh sandbox; a picture goes to files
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

The app wires it and says who may call what:

```ts
// apps/nixie
const web = createWeb({
  search: kagiSearch, // adapters/search-kagi (NEW), the one provider
  wasTyped, // threads
  readTranscript, // agent
  readZone, // threads, for the day that searches count in
  scanText: vault.scanText,
  scrubText: vault.scrubText,
  paid, // NEW, from spending
  settings: {}, // each limit and timeout of v1's config, with v1's value when left out
});

// capabilities
'web.fetch': threads, // the conversation and tasks
'web.search': threads,
'web.search-key': ['you'],
'web.set-search-key': ['you'],
'web.remove-search-key': ['you'],

// STARTS_LOADED gains web_fetch and web_search
// agent.onTranscriptOpened calls web.endTranscript with the transcript that ended
// the code feature takes readPage: web.readPageText
```

The starter rule `allow-reads` already covers both tools at any site, so the feature adds no rule.

## What changes from v1, and why

- **The host sends each request, and the sandbox only reads what came back.** In v1 a program in the
  sandbox sends the request. A v2 sandbox has no network of its own, so each request would come back
  to the host anyway. This removes the HTTP client in the sandbox and the messages between the two
  for each redirect. Each page still gets a fresh sandbox, as
  [the decision on fetch sandboxes](../../decisions/0021-a-fresh-sandbox-per-fetch.md) says. A
  picture skips it, because the host decodes pictures in v1 too.
- **A fetch names every site that nixie knows before the call:** the one asked for, the one that
  nixie rewrites it to, and the one where a stored copy came from. The rules judge a redirect's site
  when the fetch meets it. If a rule would ask you about that site, the fetch stops and names it, so
  the assistant can fetch it directly, and then you get the question.
- **You set the search key in the client.** v1 reads it from the config file.
- **A fetched picture is a file,** so the assistant can look at it again, edit it or send it.
- **A script shares the links and pages of the thread that started it.** In v1 a call from outside a
  conversation has its own.

Everything else stays as in v1. A builder could overlook these behaviours:

- GitHub, npm, PyPI and Wikipedia addresses are rewritten to their raw or JSON form. nixie goes back
  to the URL as given on a 404, a rate limit or a paused host.
- An `http` URL with no port is tried over https first.
- One URL has one link ID in a transcript, whether a search, a page or a mail showed it.
- A page that bot protection answered says so, and is never served from the stored copies.
- The assistant never sees what a search costs.
- Searches stop at 200 a day, from local midnight, and a failed one counts. The refusal says when
  they start again. This holds beside the [spending](spending.md) allowance.
- A URL that you typed may hold a secret, and so may its redirects. A setting makes that cover only
  the URL itself.
- Forgetting the conversation clears the pauses of all hosts.

### What shouldn't come along

- **An import of v1's stored pages and links.** They work only in the model session that made them,
  and that session ends with v1. The words that the assistant read stay in the history.

## The detail a builder needs

### web.fetch

```ts
type FetchInput = (
  | { url: string; fresh?: boolean }
  | { link: string; fresh?: boolean } // L12, or the whole tag as a page showed it
  | { page: string } // a page ID, with part or find
) & { part?: number; find?: string }; // part from 1; never both

interface Fetched {
  url: string; // where the fetch ended
  status: number;
  contentType: string | null;
  page: string;
  part: number;
  parts: number;
  text: string;
  isTruncated: boolean;
  isCached: boolean;
  blocked: string | null; // which bot protection answered
  matches?: { part: number; snippet: string }[]; // up to 10, and text is the first one's part
  picture?: FileID; // field.file({ types: ['image/*'], isShown: true })
}

type FetchRefusal =
  | { kind: 'refused'; reason: string; host?: string } // a secret, a rule or a private address
  | { kind: 'unknown-id'; reason: string } // from another transcript, removed, or the wrong kind
  | { kind: 'no-part'; parts: number }
  | { kind: 'no-match'; parts: number }
  | { kind: 'paused'; host: string; untilMs: number }
  | { kind: 'failed'; reason: string };
```

- **Impact:** changes nothing, and names the hosts as destinations. The contacts are the https
  origin of each, and the http one too when the URL says `http`. Reading by page ID names no site.
- **Outside text:** every output field except the numbers, the flags and the page ID, and every
  refusal's `reason` and `host`, is marked `field.outsideText()`.
- **Send:** `repeatable`, `waitMs` 30 seconds, in a lane `pages` with 3 at once. A slow page answers
  later, as any send does.
- **Tries:** up to 3 inside one attempt, for a rate limit, a server error or no answer, because the
  kernel's first retry comes after 30 seconds. The attempt returns each failure as a value, so
  `record` can word it.
- **Pauses:** a host that answers 429 or 503, or sends `retry-after`, is paused for the time it
  names, or 30 seconds, and at most 5 minutes. A later answer never shortens a pause. A call waits
  up to 5 seconds for one. Pauses live in memory, and `endTranscript` clears them.
- **Stored copy:** `apply` answers from a page fetched in the last 5 minutes, by its first or final
  URL, without a send, even while its host is paused. Only a 2xx page counts.
- **Secrets:** `apply` refuses a URL that `scanText` finds a secret in, unless `wasTyped` says that
  you typed it. The refusal names the rule and never the URL. `scrubText` cuts known secrets from
  the text, the URL and the links before nixie splits the page into parts.
- **Limits:** 2 MiB for a body, 15 seconds, 5 redirects, 20,000 bytes of text in a part, 24
  characters of a link's path in its tag, and 20 MiB of pages in a transcript. These, the pause
  times, the 5 minutes of a stored copy and the 200 searches a day are fields of `settings`.

### web.search

```ts
interface SearchInput {
  query: string;
  limit?: number; // 1 to 25, or 10
  sites?: string[];
  freshness?: 'day' | 'week' | 'month';
}

interface Hit {
  link: string; // L40, which web_fetch opens
  title: string;
  url: string;
  snippet: string | null;
  date?: string;
}

// The port that adapters/search-kagi fills.
interface SearchProvider {
  host: string;
  dollars: number;
  readHits: (input: SearchInput, reach: SearchReach) => Promise<Hits>; // network, sealed key, signal
}
```

- **Impact:** changes nothing, names the provider's host, and carries the price. The query is
  `content`, so a rule can read it.
- **Refusals:** no key, the day's searches used up, no room in the allowance, and the provider's
  `rate-limited`, `refused`, `failed` and `no-answer`. The provider's own words are marked as
  outside text.
- **Charge:** `check` looks at the day's count and calls `paid.readRoom`. `apply` counts the search
  and charges it once under the action's ID, and `record` settles. The charge stays when nixie can't
  tell whether the provider billed.
- **Send:** `waitMs` 15 seconds, and up to 3 tries under the one charge.

### The search key

`web.set-search-key` takes `{ key }` as a secret input, and `secrets.put` binds it to the provider's
origin. It widens access. A second call replaces the key. `web.remove-search-key` takes the tool
away. A small **Web search** page in the client shows the key's fingerprint, with a form to set or
replace it and a button to remove it.

### What nixie keeps

| Event          | Subject     | Clear                                                | Sealed                           |
| -------------- | ----------- | ---------------------------------------------------- | -------------------------------- |
| `web.fetched`  | `web.page`  | transcript, status, bytes, fingerprints of both URLs | final URL, parts, bot protection |
| `web.linked`   | `web.links` | transcript, first number, a fingerprint for each URL | the URLs, in order               |
| `web.searched` | none        | local date                                           | none                             |

Two tables, `web_pages` and `web_links`, hold the clear fields and the event that has the words. A
third, `web_search_days`, counts the searches of each day. Links have a subject of their own, so
dropping a page's words for room leaves its links working.

`readPageText` joins all parts of a page, with the link tags left in. Only the thread whose
transcript fetched the page gets it. The [code feature](scripts.md) passes the text to a program.

### When something ends or fails

- **You forget the conversation, or it opens a new transcript.** `endTranscript` drops that
  transcript's pages and links. A fetch that is still out finds in `record` that `readTranscript` no
  longer gives the transcript it started for. It stores nothing, and says to fetch the page again by
  its URL.
- **A transcript passes 20 MiB of pages.** `record` calls `tx.dropWords` on the oldest, and never on
  the newest. The page ID then answers that the page was removed for room.
- **You pause nixie.** A stored page still answers. A new fetch or search waits until you resume.
- **nixie crashes during a fetch.** The kernel sends it again. A search goes again too, under the
  same charge.
- **A site or the provider never answers.** The call fails and says so.

## How it's built

Nothing is built. The change that lets regular tools and scripts each stand alone comes first,
because it makes a script count as the thread that started it.

1. **Read a page:** port v1's `guests/fetch` as a program that takes a body, its type and its URL,
   and returns text and links. [Mail](mail.md) needs the same program for HTML.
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
- `guests/fetch/src/page/read-html` and `guests/fetch/src/utils/build-readable-text`

`bun verify` gets a `web` feature, with a scripted site and a scripted search provider:

- [ ] Set a key, search, and open a hit by its link ID.
- [ ] Fetch a long page, find a word in it, and open the part that holds it.
- [ ] Deny a site, then fetch a page that redirects there. The result names the site, and nothing
      reaches it.
- [ ] Forget the conversation during a fetch. No page is kept.
