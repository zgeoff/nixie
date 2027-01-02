# web

The assistant searches the web and reads public pages, and follows a link by its short ID. The user
pastes the search key on the "Web search" page, `/web-search`.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- key: after saving a key, look for its fingerprint, "Replace the key" and "Remove the key". If
  nixie can't open the saved key, paste another one. The assistant has no search tool until nixie
  holds a key.
- key approval: the assistant can ask to connect with a key from chat. The card waits without the
  key on display.
- search: each hit has a link ID, such as L1. The service can charge for a search. See the
  [spending map](feature-spending.md).
- page: a fetch returns one part of the page, with an ID for each link and one for the page. A fetch
  with `find` returns the part that holds the words.
- address check: a query value that looks like a key can pass. Nixie checks the address and each
  redirect for stored values, with an exception for an address the user typed.
- download: a binary response up to 25 MiB can become a saved file. An incomplete download yields no
  file. Can't be driven: the local stand-in serves web pages and redirects.
- denied site: when a rule denies a site, nixie never sends it a request, even when another page
  redirects there.
- fresh start: after "Start fresh", the link IDs and page IDs of the last conversation no longer
  open. A press during a fetch can't be driven, because the button is off while a turn runs.

## How a user reaches it

- In Tinker, open "Web search" to set the key.
- In the conversation, ask for information from a web page.

## How to drive it

Run these checks only on `local` with the scripted model. On `preview`, even a scripted reply can
send a real search or fetch. On `local`, use only the search service and the two sites in
[Gotchas](#gotchas).

Save a key first. To have the search service refuse each search, save `refused-key`. To have it ask
nixie to wait a minute, save `limited-key`. Searches work with any other key:

```wringer
bun verify browser goto /web-search
bun verify browser click --role button --name 'Add a key'
bun verify browser type --label 'Kagi API key' --value 'pear-pear-pear'
bun verify browser click --role button --name 'Save the key'
```

If the browser asks for a passkey, press "Add a passkey". Wait for the fingerprint.

```wringer
bun verify browser snapshot --until-text 'Key fingerprint'
```

Press "Replace the key", then "Cancel". Press "Remove the key". Choose "Keep" in the dialog and
check that the fingerprint stayed the same. "Remove it" disables web search until the user saves a
new key.

To check the approval path on a fresh local test build, add a passkey first and queue a connection
with an invented key:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"web_connect","input":{"key":"apricot-stand-in"}}]}' --text 'The connection is waiting.'
```

Send a message and look for the card in "Approvals" while "Web search" still shows the service as
disconnected. Answer as in the [approvals map](feature-approvals.md). Check that activity and the
tool result omit the key. If the user typed the key into chat, the message retains it.

Queue a reply that searches and then fetches, and send a message with the steps in the
[chat map](feature-chat.md). Send one message for each reply that you queue. In `--web-fetches`,
name each page by its `url` or its `linkID`, or set `lastPage` to true for the page of the fetch
before. Add `find` or `part` to read on in a page:

```wringer
bun verify action script-reply --web-search '{"query":"spring tides"}' --web-fetches '[{"linkID":"L1"},{"linkID":"L2"}]' --text 'The office opens at 9.'
bun verify action script-reply --web-fetches '[{"url":"https://tides.example/long"},{"lastPage":true,"find":"neap"}]' --text 'The neap comes on the ninth.'
bun verify conversation turn
bun verify model input
```

Read which sites nixie asked in the `web-site.asked` records of `conversation turn`. Read what the
model got back with `model input`.

Invent a 12-character value with mixed-case letters and digits. Add it as the `token` query
parameter to `https://tides.example/long` and queue a fetch of that URL. Send a message that asks
for the page without quoting the address, then look for the page in the model's input. Save a
separate invented value as the search key and try a fetch whose address contains it. Confirm that
the refusal omits the key.

To check a denied site, write a rule that refuses the harbour site, with the other steps in the
[rules map](feature-rules.md):

```wringer
bun verify browser goto /rules/new
bun verify browser type --role textbox --name Name --value 'no harbour'
bun verify browser press End --role combobox --name 'What nixie does'
bun verify browser type --role textbox --name Places --value 'host harbour.example'
bun verify browser type --role textbox --name Operation --value 'web.fetch'
bun verify browser click --role button --name Test
bun verify browser click --role button --name Save
```

Then queue a fetch of `https://tides.example/away` and send a message. That page redirects to
`https://harbour.example/hours`. With "Ask me first" in "What nixie does", a fetch of the harbour
page waits on "Approvals".

To check that IDs expire, keep the page ID and a link ID from one fetch. Press "Start fresh" and
queue two `web_fetch` calls with `--tool-calls`. Pass the old `pageID` with `part: 1` in one call
and the old `linkID` in the other. Check both refusals in the model's input.

## Gotchas

- For searches and fetches, `local` stands in for only `https://tides.example`,
  `https://harbour.example` and the search service. A fetch of any other page goes to the real web.
- Saving a key gives nixie more freedom, so add a passkey when the page asks for one. See the
  [sign-in map](feature-sign-in.md).
- `https://tides.example/slow` answers after 8 seconds.
