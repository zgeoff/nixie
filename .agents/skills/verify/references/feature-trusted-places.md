# trusted-places

Contents: [Journey](#journey), [End state](#end-state).

The user trusts a site once, and every tool reads the same answer. The user asks the assistant to
fetch a page and open it in its browser. On `local`, a scripted model answers in place of the real
one. It calls `web.fetch`, then `computer.browser_open`, on the harness's page on `pages.test`. Once
the site is trusted at read, nixie holds neither call, and the log shows that one entry of the
directory allowed both.

Run this journey on `local` only. The `trust-site` action, the `use-computer` action and the page on
`pages.test` exist only in `local`'s test build. On `preview`, skip the journey and list the feature
as not verified because it needs `local`.

Before you start:

- The features table lists [computer-browser](feature-computer-browser.md) first. When it ran since
  `up`, run `bun verify up --restart` and `doctor` before this journey. Once the user approves
  `pages.test` in computer-browser, the browser no longer asks about it, and this journey no longer
  shows what trusting the site changes.
- No page adds a place, so the `trust-site` action adds the entry through the test build.

## Journey

1. Record every later command under this feature, and sign the browser in:

   ```bash
   bun verify use --feature trusted-places
   bun verify sign-in
   ```

2. Trust the site at read. The action adds the entry for `pages.test` to the directory, puts a
   snapshot that holds it in force, and returns the short ID of the entry.

   ```bash
   PLACE=$(bun verify action trust-site --domain pages.test --get place)
   [[ -n $PLACE ]]
   ```

3. Send the user's message and script the model's turn. `use-computer --kind fetch-and-open` sends
   the message "Fetch the page, then open it in your browser.", and queues 3 replies: a `web.fetch`
   call on the harness's page, a `computer.browser_open` call on the same page, and the text in
   `--text`.

   ```bash
   bun verify action use-computer --kind fetch-and-open --text 'The assistant fetched and opened the page.' --expect-data '{"replies":3}'
   ```

4. Wait for the turn. Give `--reply` the same text as `--text` in step 3.

   ```bash
   bun verify conversation turn --message 'Fetch the page, then open it in your browser.' --reply 'The assistant fetched and opened the page.'
   ```

5. Check that nixie holds neither call. Each command checks once, with no wait.

   ```bash
   bun verify proposals --tool web.fetch --waiting none
   bun verify proposals --tool computer.browser_open --waiting none
   ```

6. Check that one place allowed both calls. The query returns `web.fetch` then
   `computer.browser_open`, each allowed by a place at `read`, and the second query counts one place
   across both.

   ```bash
   bun verify db query "select json_extract(payload, '$.tool') as tool, json_extract(decision, '$.outcome') as outcome, json_extract(decision, '$.permissions[0].by') as by, json_extract(decision, '$.permissions[0].trust') as trust from records where kind = 'tool_called' and json_extract(payload, '$.tool') in ('web.fetch', 'computer.browser_open') order by sequence" --expect-data '{"rows":[{"tool":"web.fetch","outcome":"allow","by":"place","trust":"read"},{"tool":"computer.browser_open","outcome":"allow","by":"place","trust":"read"}]}'
   bun verify db query "select count(*) as calls, count(json_extract(decision, '$.permissions[0].placeID')) as placed, count(distinct json_extract(decision, '$.permissions[0].placeID')) as places from records where kind = 'tool_called' and json_extract(payload, '$.tool') in ('web.fetch', 'computer.browser_open')" --expect-data '{"rows":[{"calls":2,"placed":2,"places":1}]}'
   ```

## End state

- In step 2, the directory holds the site at read.
- In step 5, nixie holds no call of either tool. [computer-browser](feature-computer-browser.md)
  shows that the browser asks about a site that nobody trusted.
- In step 6, the decision of each call names the same place at read as its permission: `web.fetch`
  and the browser read one answer.
