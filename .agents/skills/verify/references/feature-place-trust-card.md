# place-trust-card

Contents: [Journey](#journey), [End state](#end-state).

Check that the user can trust a place from the card on a held call, and that the conversation later
shows one line for each place the assistant acted on. On `local`, a scripted model answers in place
of the real one. It calls `computer.screenshot`, then `computer.screen_click` at the point 640, 400,
on the tab that computer-browser left open on the harness site. nixie holds the click, and its card
offers "Trust this place to read" and "Trust this place to act" beside the approval. The first
answer approves the click, adds `pages.test` to the directory at `read` and writes no rule. Once the
site is at `act`, a second click runs with no card, and the conversation shows one line that names
the site and the tool.

Run this journey on `local` only. The `use-computer` action, the `trust-site` action and the page on
`pages.test` exist only in `local`'s test build. On `preview`, skip the journey and run no `done`.
In your reply, list the feature as not verified because it needs `local`.

The card's "Trust this place to act" answer takes a passkey, which a journey cannot give. Step 8
raises the site with the `trust-site` action, which writes the same change.

Before you start:

- Run [computer-browser](feature-computer-browser.md) first, in the same `up`. It leaves a tab open
  on the harness site, which the click lands on. Without that tab, the click lands on no browser
  window, and the card names no place.
- Run this journey once per `up`, and before [trusted-places](feature-trusted-places.md), because
  each of them adds the entry for `pages.test`. Before you run either again, even after a failed
  journey, run `bun verify up --restart` and `bun verify doctor`. Then run computer-browser and this
  journey, in that order.

## Journey

1. Record every later command under this feature, and sign the browser in:

   ```bash
   bun verify use --feature place-trust-card
   bun verify sign-in
   ```

2. Send the user's message and script the model's turn. `use-computer --kind screen` sends the
   message "Look at your screen and click the middle of it.", and queues 3 replies: a
   `computer.screenshot` call, a `computer.screen_click` call at 640, 400, and the text in `--text`.

   ```bash
   bun verify action use-computer --kind screen --text 'The assistant clicked the middle of the screen.' --expect-data '{"replies":3}'
   ```

3. Wait for the turn. The reply arrives before the approval, because nixie gives the model a tool
   result of `queued` for the held click.

   ```bash
   bun verify conversation turn --message 'Look at your screen and click the middle of it.' --reply 'The assistant clicked the middle of the screen.'
   ```

4. Check that nixie holds the click. Then script the model's text for the turn that the approval
   starts, or that turn fails.

   ```bash
   bun verify proposals --tool computer.screen_click --waiting pending --wait-ms 10000
   bun verify action script-reply --text 'Thanks, I have your answer.' --expect-data '{"replies":1}'
   ```

5. Open the approvals page, and find the held click's item. It reads "Run computer.screen_click to
   pages.test:", then a port, then "(send).".

   ```bash
   bun verify browser goto /proposals
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Run computer.screen_click to pages.test:' --get snapshot)
   ITEM_LINE=$(grep -m1 -E 'generic "Run computer\.screen_click to pages\.test:[0-9]+ \(send\)\." .*\[cursor=pointer\]' <<<"$SNAPSHOT")
   [[ $ITEM_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   ```

6. Check that the expanded card offers both trust answers, then answer with "Trust this place to
   read":

   ```bash
   bun verify browser snapshot --until-text 'button "Trust this place to read"' --until-text 'button "Trust this place to act"'
   bun verify browser click --role button --name 'Trust this place to read'
   ```

7. Check the answer: nixie holds no call of the tool, the click ran, the directory holds
   `pages.test` at `read`, and the answer wrote no rule.

   ```bash
   bun verify proposals --tool computer.screen_click --waiting none --wait-ms 10000
   bun verify db query "select json_extract(payload, '$.outcome') as outcome from records where kind = 'proposals.settled' and json_extract(payload, '$.family') = 'action' order by sequence desc limit 1" --expect-data '{"rows":[{"outcome":"approved"}]}'
   bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'computer.screen_click'" --wait-ms 10000 --expect-data '{"rows":[{"status":"done"}]}'
   bun verify db query "select kind, domain, trust, origin from places" --expect-data '{"rows":[{"kind":"site","domain":"pages.test","trust":"read","origin":"added"}]}'
   bun verify db query "select count(*) as rules from records where kind like '%rule%'" --expect-data '{"rows":[{"rules":0}]}'
   ```

8. Raise the site to `act`, then send the same turn again. The entry now allows the click, so nixie
   holds nothing, and the click writes one `places.acted` record.

   ```bash
   PLACE=$(bun verify action trust-site --domain pages.test --trust act --get place)
   [[ -n $PLACE ]]
   bun verify action use-computer --kind screen --text 'The assistant clicked again.' --expect-data '{"replies":3}'
   bun verify conversation turn --message 'Look at your screen and click the middle of it.' --reply 'The assistant clicked again.'
   bun verify proposals --tool computer.screen_click --waiting none
   bun verify db query "select json_extract(payload, '$.tool') as tool from records where kind = 'places.acted'" --expect-data '{"rows":[{"tool":"computer.screen_click"}]}'
   ```

9. Open the conversation, and check the line for the place:

   ```bash
   bun verify browser goto /
   bun verify browser snapshot --until-text 'region "places acted"' --until-text 'heading "pages.test: computer.screen_click"'
   bun verify judge 'The "places acted" region sits after the tool line of the last turn, and the turn that the approval started shows no such region.'
   ```

## End state

- In step 6, the card offered both trust answers beside the approval.
- In step 7, nixie holds no call, the click's outcome is `done`, the directory holds `pages.test` at
  `read`, and the answer wrote no rule.
- In step 8, the second click ran with no card, and its call has one `places.acted` record.
- In step 9, the conversation shows one line, "pages.test: computer.screen_click", after the last
  turn's tool line.
