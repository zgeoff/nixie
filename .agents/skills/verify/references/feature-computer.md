# computer

The assistant has one computer: a desktop with a browser and a terminal, which keeps its files and
its sign-ins. The user watches it live, takes it over for what only a person can do, and hands it
back.

## Sub-features

- pages: the assistant opens a web page, reads it, and fills in and presses what is on it.
- card: when a rule asks before a press or a typed text, the user finds the site, the text and the
  control on the card. Only the card for a click on the screen has a picture.
- live-view: the "Computer" page shows the desktop live. The user's keys and pointer do nothing
  there until they take over. The assistant hears of the view opening and closing, each in a new
  turn.
- take-over: the user takes the desktop for that page with "Take over", and returns it with "Hand
  back". The assistant hears of the hand-back in a new turn.
- ask: the assistant asks the user to take over. The user reads the reason in a line on every page,
  which has its own "Take over" button.
- shell: the assistant runs commands in the terminal, and writes, reads and exports files.

## How a user reaches it

- "Computer" in the main menu, at `/computer`.
- "Take over" in the line that shows on every page while the assistant asks.
- Ask in the conversation for something on a web page.

## How to drive it

Build the image from the repo root with
`docker build -f guests/computer/Dockerfile -t computer:local .`. Run
`NIXIE_VERIFY_COMPUTER=computer:local bun verify up --restart`, and set the variable again on each
later restart. Open only `tide-shop.example`, a shop that the test build serves over http and https.
Any other address goes out to the internet.

Queue 5 replies first, because each of these starts a turn, in this order: your message, your answer
to the card, the live view opening, the hand-back, and the live view closing. In each step of
`--computer`, name the tool in `use` and put its fields in `input`. To pick a control, put its name
in `control`, from the page as the assistant last read it:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"http://tide-shop.example/"}},{"use":"browser_read"},{"use":"browser_fill","control":"Name","input":{"value":"Marlow"}}]' --text 'I typed the name.'
bun verify action script-reply --computer '[{"use":"hand_over","input":{"reason":"The shop wants a person to type a word"}}]' --text 'I asked you to take over.'
bun verify action script-reply --text 'You are watching.'
bun verify action script-reply --computer '[{"use":"browser_read"}]' --text 'The order is placed.'
bun verify action script-reply --text 'You stopped watching.'
```

Send a message as the [chat map](feature-chat.md) says, and wait for the first reply. Then open the
card and approve it. The card shows the typed text under "Text", and the control under "Target",
such as "Control E1 in tab t1":

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Fill in a field on tide-shop.example.'
bun verify browser click --role button --name 'Allow once'
bun verify browser goto /
bun verify browser snapshot --until-text 'nixie asks you to take over the computer'
```

Press "Take over" in the line that asks, on any page but "Computer". It opens the "Computer" page
and takes the desktop over, with the cursor still in the shop's "Name" field. Type one more letter
of the name there, and press Enter to send the form:

```wringer
bun verify browser click --role button --name 'Take over'
bun verify browser snapshot --until-text 'You have taken over the computer'
bun verify browser press e --role application --name "The computer's desktop"
bun verify browser press Enter --role application --name "The computer's desktop"
bun verify browser screenshot
```

The shop then asks for the word gull typed backwards. Press l, l, u, g and Enter the same way, one
key in each command. Take a `browser screenshot`, and check that it shows the shop's thanks to
"Marlowe", which proves that your keys reached the page. Hand the desktop back. The assistant reads
the same page in its new turn, so a request to the model holds the name you typed:

```wringer
bun verify browser click --role button --name 'Hand back'
bun verify model received --text 'handed the computer back'
bun verify model received --text 'Thank you, Marlowe'
```

Once `bun verify conversation turn` shows the reply to the hand-back, close the live view with
`browser goto /`, and wait there for the last reply.

To check two tabs, run `up --restart` first, because nixie counts tab names from `t1` at each start.
Queue this reply and send one message. No card shows:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"http://tide-shop.example/"}},{"use":"browser_open","input":{"url":"http://tide-shop.example/"}},{"use":"browser_read","input":{"tabID":"t1"}},{"use":"browser_close","input":{"tabID":"t2"}}]' --text 'I closed the second tab.'
```

To check the screen, keep a page open and queue 2 replies, because your answer to the card starts a
turn. Send one message. The card "Click a point on tide-shop.example" shows "Page", and "Screen"
with the picture and a ring at the point. Approve it with "Click":

```wringer
bun verify action script-reply --computer '[{"use":"screenshot"},{"use":"screen_click","input":{"x":640,"y":400}}]' --text 'I asked to click.'
bun verify action script-reply --text 'I clicked.'
```

To check the shell and files, send one message for each of these replies. No card shows for either.
After the first, `bun verify model input` shows the command's output. After the second, "tides.txt"
is on the "Files" page:

```wringer
bun verify action script-reply --computer '[{"use":"run","input":{"command":"echo tide > tides.txt; ls -l"}}]' --text 'I wrote the file.'
bun verify action script-reply --computer '[{"use":"read_file","input":{"path":"tides.txt"}},{"use":"export_file","input":{"path":"tides.txt"}}]' --text 'I exported the file.'
```

To let the assistant press a button such as "Continue" without a card, write a rule for
`computer.send` and `computer.fetch`, as the [rules map](feature-rules.md) says.

## Gotchas

- The desktop is a picture, so look at a `browser screenshot`: a snapshot shows none of it. A new
  page shows a moment late, so take screenshots until one shows the page, then type.
- A click on the desktop lands in its middle. Move to a field with Tab or Shift+Tab, one press at a
  time.
- While the assistant asks, two "Take over" buttons show on the "Computer" page. Click one by its
  ref.
- Press `Control+a`, with a small letter. `Control+A` reaches the desktop as Ctrl+Shift+A.
- The first page waits for the desktop to start. On a busy machine that can outlast a snapshot's 10
  seconds, so run the snapshot again before you call it a failure.
- A lapsed ask, and a click or a command that waited for the hand-back, each start a turn too. Queue
  a reply for each one first.
- After you reload the page, press "Take over" again, or the assistant gets the desktop back a
  minute later.
- Without `NIXIE_VERIFY_COMPUTER`, nixie has no computer. You see that on the page, and each
  scripted step fails.
