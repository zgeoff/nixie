# computer

The assistant has a computer of its own: a shell, a browser and a desktop in the computer sandbox.
The model writes and reads files in the shell, opens and drives pages in the browser, takes
screenshots and clicks the screen. A call that only reads runs at once, and a screen act that sends
to a site waits for the user's approval, unless a rule that you wrote allows the call. The computer
page shows the desktop live, and the user can take it over and hand it back.

## Sub-features

- shell: `computer.write_file` and `computer.read_file` keep files under the shell's own folder.
  Check each result to see whether the computer's disk was new. `computer.run` runs a command at
  once under the starter rule `allow-shell`.
- browser: `computer.browser_open`, `computer.browser_navigate` and `computer.browser_reload` run at
  once on a site outside the places directory, and nixie stores each page it loads.
- browser controls: on a held `computer.browser_click` or `computer.browser_fill`, check the site
  and what the assistant wants to do. "Allow once" approves this attempt. The browser can reuse a
  control number, so check that nixie never offers "Always allow" for these calls.
- screen: `computer.screenshot` runs at once. `computer.screen_click` on a browser window waits on a
  card. Check the site and click point on the card. To mark the site known, expand "Remember a
  permission" as the [places map](feature-places.md) describes. Expect a screenshot with the result
  when it fits and the next request still includes it.
- turn-details: in the conversation, expand "Tools" in the turn's details. Check each call's region
  for its name, input, result and "Forget this result".
- watch: on `/computer`, check the desktop image and the status. Check whether the computer is
  waking and whether your input reaches it.
- take-over: press "Take over" to control the desktop with the keyboard and pointer. Check the
  status, then press "Hand back" to return control. Nixie records both actions for the model. After
  hand-back, check the model input for every open tab's ID and site. Check that nixie stores these
  details only in the record's erasable fields.
- handover: the model can ask the user to take over, for a reason, such as a page that asks for a
  CAPTCHA.
- moving: while the computer's disk moves to a new image, `/computer` says that the computer is
  moving to a new version and connects once the move ends.

## How a user reaches it

- Ask in the conversation for work on the computer. The model calls the computer's tools.
- Open "Computer" in the main navigation, and press "Take over" or "Hand back".
- Approve a held click on the approvals page.

## How to drive it

On `local`, `action use-computer` sends the user's message and queues the model's turn.
`--kind shell` writes and reads a file, `--kind browser` opens the test build's page on the host
`pages.test`, and `--kind screen` takes a screenshot and clicks the middle of the screen. Read the
turn on the conversation page, and each page the browser stored:

```wringer
bun verify action use-computer --kind shell --text 'The assistant wrote the note and read it back.'
bun verify action use-computer --kind browser --text 'The assistant opened the page.'
bun verify browser snapshot --wait-ms 20000 --until-text 'The assistant opened the page.'
bun verify db query "select url from web_fetch_pages"
```

For browser controls, keep the tab and port from the open page. Queue each tool call with
`action script-reply --text '<reply>' --mcp-call '{"tool":"<tool>","input":{...}}'`. Send a message
after each queued reply as the [chat map](feature-chat.md) describes.

- Give `computer.browser_navigate` the `tab` and the full `url` of `/login` on the same site. Read
  the control numbers in the latest snapshot.
- For `computer.browser_fill`, pass the `tab`, the email field's number as `element` and an invented
  address as `value`. Queue a reply before pressing "Allow once". Repeat the fill to check that
  nixie asks again.
- For `computer.browser_click`, pass the `tab` and the sign-in button's number as `element`. Check
  the permissions under "Remember a permission" before you answer.

For a screen click, queue the reply for the turn after the answer. Read the held click on the
approvals page. Approve it with "Run computer.screen_click to <host>" for the site and port on the
card. Check that the latest outcome belongs to the click and the model's input includes the result.

```wringer
bun verify action use-computer --kind screen --text 'The assistant clicked the middle of the screen.'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify proposals --tool computer.screen_click
bun verify browser goto /proposals
bun verify db query "select kind, payload from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'computer.screen_click' order by sequence desc limit 1"
bun verify model input
```

Watch the desktop, take over and hand back. Queue 2 replies first because nixie calls the model
twice on hand-back, once for each action. In the second request, check for the open tabs after
"Tabs:".

```wringer
bun verify action script-reply --text 'I see you took over.'
bun verify action script-reply --text 'Thanks for handing it back.'
bun verify browser goto /computer
bun verify browser click --role button --name 'Take over'
bun verify browser click --role button --name 'Hand back'
bun verify db query "select kind from records where kind like 'computer.%' order by sequence"
bun verify model input
```

Run `use-computer` with `browser-two-tabs`, `browser-navigate`, `fetch-and-open` and
`shell-processes` for the remaining checks. To have the model ask the user to take over, queue
`action script-reply --handover '{"reason":"<reason>"}'`. Send a message as the
[chat map](feature-chat.md) describes.

## Gotchas

- `local` can't move the computer to a new image, because every run starts with no earlier disk. To
  check a move, run `bun run test:heavy` with the paths of the
  [move tests](../../../../modules/connectors/src/computer/ready-sandbox.heavy.test.ts) and the
  [computer page tests](../../../../apps/web/src/components/computer-view.heavy.test.tsx).
- Only the first computer call after `up` finds the disk new. Run `up --restart` to drive a new
  disk.
- A click lands on the tab that an earlier `--kind browser` left open. With no tab, the card names
  no host. Open a page before you click.
- The test build runs the shell as a plain process and the browser headless, with no network limits,
  and its desktop is a fixed picture. A pass shows nothing about the sandbox's network.
- With one reply queued, the hand-back's turn fails with "Claude API error" and retries on nixie's
  clock. Queue 2 more replies, and move the clock a minute to retry it.
- `use-computer` waits for nothing: read the page or the records until the closing reply shows.
