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
- screen: `computer.screenshot` runs at once. `computer.screen_click` on a browser window waits as
  "Run computer.screen_click to <host> (send).", whose card shows the group "Screen this click lands
  on" with the screen and the click point, and the buttons "Run computer.screen_click to <host>",
  "Trust this place to read", "Trust this place to act", "Always allow" and "Defer". The approved
  click's outcome keeps a picture of the screen.
- turn-details: the conversation names each call in the turn's details, such as "computer write
  file: notes/hello.txt". Expanded, the group "Tools <n>" holds a region per call, with its input,
  its result and "Forget this result".
- watch: `/computer` shows the heading "Computer", the desktop as the image "The computer's
  desktop", and a status: "The computer is waking." while it starts, then "Your input won't reach
  the computer until you take over.".
- take-over: "Take over" gives the user's keys and pointer to the desktop, and the status reads "You
  have taken over the computer.". "Hand back" ends it. Each writes a record that the model reads,
  and the hand-back lists every open tab with its tab ID and site.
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

The held click needs the reply for the turn after its answer. Queue it, find the card, and approve
it with the buttons above:

```wringer
bun verify action use-computer --kind screen --text 'The assistant clicked the middle of the screen.'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify proposals --tool computer.screen_click --waiting pending --wait-ms 20000
bun verify browser goto /proposals
bun verify db query "select kind, payload from records where kind = 'action.outcome' order by sequence desc limit 1"
```

Watch the desktop, take over and hand back. Queue a reply first: the hand-back starts a turn.

```wringer
bun verify action script-reply --text 'Thanks for handing it back.'
bun verify browser goto /computer
bun verify browser click --role button --name 'Take over'
bun verify browser click --role button --name 'Hand back'
bun verify db query "select kind from records where kind like 'computer.%' order by sequence"
```

Other kinds of `use-computer` cover the rest: `browser-two-tabs`, `browser-navigate`,
`fetch-and-open` and `shell-processes`. `action script-reply --handover` asks the user to take over.

## Gotchas

- Only the first computer call after `up` finds the disk new. Start a new run with `up --restart`
  when your check needs `isDiskNew: true`.
- A click lands on the tab that an earlier `--kind browser` left open. With no tab, the card names
  no host. Open a page before you click.
- The test build runs the shell as a plain process and the browser headless, with no network limits,
  and its desktop is a fixed picture. A pass shows nothing about the sandbox's network.
- `browser click --text` misses a card's summary whose text sits in several elements. Click its ref.
- `use-computer` waits for nothing: read the page or the records until the closing reply shows.
