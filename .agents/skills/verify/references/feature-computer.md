# computer

The assistant has a computer of its own: a shell, a browser and a desktop in the computer sandbox.
The model writes and reads files in the shell, opens and drives pages in the browser, takes
screenshots and clicks the screen. A call that only reads runs at once, and a screen act that sends
to a site waits for the user's approval, unless the places directory trusts the site to act. The
computer page shows the desktop live, and the user can take it over and hand it back.

## Sub-features

- shell: `computer.write_file` and `computer.read_file` keep files under the shell's own folder.
  Each result says whether the computer's disk was new. `computer.run` runs a command, and waits for
  approval first.
- browser: `computer.browser_open`, `computer.browser_navigate` and `computer.browser_reload` run at
  once on a site that no place names, and nixie stores each page it loads.
- screen: `computer.screenshot` runs at once. `computer.screen_click` on a browser window waits on a
  card that names the site and shows the screen with the click point, with a button that runs the
  click and buttons that trust the place. The approved click's result says in `isShown` whether a
  picture of the screen follows it, and the model gets that picture with the result. nixie stores no
  copy of it.
- turn-details: the conversation names each call in the turn's details. Expanded, the group "Tools"
  holds a region per call, with its input, its result and "Forget this result".
- watch: `/computer` shows the desktop as an image, and a status that says whether the computer is
  waking and whether your input reaches it.
- take-over: "Take over" gives the user's keys and pointer to the desktop, and the status says so.
  "Hand back" ends it. Each writes a record that the model reads. The hand-back's input to the model
  lists every open tab with its tab ID and site, which the record keeps in its erasable fields, not
  in its payload.
- handover: the model can ask the user to take over, for a reason, such as a page that asks for a
  CAPTCHA.

## How a user reaches it

- Ask in the conversation for work on the computer. The model calls the computer's tools.
- Open "Computer" in the main navigation, and press "Take over" or "Hand back".
- Approve a held click on the approvals page.

## How to drive it

On `local`, `action use-computer` sends the user's message itself and queues the model's turn:
`--kind shell` writes and reads a file, `--kind browser` opens the test build's page on the host
`pages.test`, and `--kind screen` takes a screenshot and clicks the middle of the screen. Read the
turn on the conversation page, and each page the browser stored:

```wringer
bun verify action use-computer --kind shell --text 'The assistant wrote the note and read it back.'
bun verify action use-computer --kind browser --text 'The assistant opened the page.'
bun verify browser snapshot --wait-ms 20000 --until-text 'The assistant opened the page.'
bun verify db query "select url from web_fetch_pages"
```

Queue the reply for the turn after the answer, read the held click, and approve it on the approvals
page with the button "Run computer.screen_click to <host>", where `<host>` is the site and port the
card names. The newest outcome is the click's, and the model's input holds its result:

```wringer
bun verify action use-computer --kind screen --text 'The assistant clicked the middle of the screen.'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify proposals --tool computer.screen_click
bun verify browser goto /proposals
bun verify db query "select kind, payload from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'computer.screen_click' order by sequence desc limit 1"
bun verify model input
```

Watch the desktop, take over and hand back. Queue 2 replies first: the hand-back starts a turn that
asks the model twice, once for the take-over and once for the hand-back, and the input of the second
lists the open tabs after "Tabs:".

```wringer
bun verify action script-reply --text 'I see you took over.'
bun verify action script-reply --text 'Thanks for handing it back.'
bun verify browser goto /computer
bun verify browser click --role button --name 'Take over'
bun verify browser click --role button --name 'Hand back'
bun verify db query "select kind from records where kind like 'computer.%' order by sequence"
bun verify model input
```

Drive the rest with the other kinds of `use-computer`: `browser-two-tabs`, `browser-navigate`,
`fetch-and-open` and `shell-processes`. `action script-reply --handover '{"reason":"<reason>"}'`
asks the user to take over, for that reason, once you send a message as the
[chat map](feature-chat.md) says.

## Gotchas

- Only the first computer call after `up` finds the disk new. Run `up --restart` to drive a new
  disk.
- A click lands on the tab that an earlier `--kind browser` left open. With no tab, the card names
  no host. Open a page before you click.
- The test build runs the shell as a plain process and the browser headless, with no network limits,
  and its desktop is a fixed picture. A pass shows nothing about the sandbox's network.
- With one reply queued, the hand-back's turn fails with "Claude API error" and retries on nixie's
  clock. Queue 2 more replies, and move the clock a minute to retry it.
- `use-computer` waits for nothing: read the page or the records until the closing reply shows.
- `--kind shell-processes` leaves a held `computer.run` on the approvals page, which a later
  "Approve all routine" approves. Drive it last, or answer its card.
