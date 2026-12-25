# computer

The assistant has one computer: a desktop with a browser and a terminal, which keeps its files and
its sign-ins. The user watches it live, takes it over for what only a person can do, and hands it
back.

## Sub-features

- pages: the assistant opens a web page, reads it, and fills in and presses what is on it.
- card: when a rule asks before a press or a typed text, the user finds the site and the control on
  the card, with a picture of the page that has a ring at the control.
- live-view: the "Computer" page shows the desktop live. The user's keys and pointer do nothing
  there until they take over.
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
`docker build -f guests/computer/Dockerfile -t computer:local .`. Start the test build with
`NIXIE_VERIFY_COMPUTER=computer:local`. Open only `http://tide-shop.example/`, a shop that the test
build serves. Any other address goes out to the internet.

Queue the assistant's steps, then one plain reply for the turn that your answer to the card starts,
and send a message as the [chat map](feature-chat.md) says. Open the card and approve it. In each
step, name the tool in `use` and put its fields in `input`. To pick a control, put its name in
`control`, from the page as the assistant last read it:

```wringer
bun verify action script-reply --computer '[{"use":"browser_open","input":{"url":"http://tide-shop.example/"}},{"use":"browser_read"},{"use":"browser_fill","control":"Name","input":{"value":"Marlow"}}]' --text 'I typed the name.'
bun verify action script-reply --text 'Your name is in.'
bun verify browser goto /approvals
bun verify browser click --role button --name 'Fill in "Name" on tide-shop.example'
bun verify browser click --role button --name 'Fill in'
```

To let the assistant go on without a card, have it write a rule for `computer.send` and
`computer.fetch`, as the [rules map](feature-rules.md) says. Then queue the ask, plus one reply for
the turn that the hand-back starts, and send a message:

```wringer
bun verify action script-reply --computer '[{"use":"browser_read"},{"use":"browser_click","control":"Continue"},{"use":"hand_over","input":{"reason":"The shop wants a person to type a word"}}]' --text 'I asked you to take over.'
bun verify action script-reply --computer '[{"use":"browser_read"}]' --text 'The order is placed.'
bun verify browser snapshot --until-text 'nixie asks you to take over the computer'
```

The shop asks for the word gull typed backwards. Press "Take over" in the line that asks, on any
page but "Computer". It opens the "Computer" page, where you type on the desktop with the keyboard:

```wringer
bun verify browser click --role button --name 'Take over'
bun verify browser snapshot --until-text 'You have taken over the computer'
bun verify browser press l --role application --name "The computer's desktop"
bun verify browser screenshot
bun verify browser click --role button --name 'Hand back'
```

Read what the assistant hears of the hand-back with `bun verify model input`, and its new turn with
`bun verify conversation turn`.

## Gotchas

- The desktop is a picture, so a snapshot shows none of what is on it. Look at a
  `browser screenshot`.
- A click on the desktop lands in its middle. Move to a field with Tab or Shift+Tab, one press at a
  time.
- While the assistant asks, two "Take over" buttons show on the "Computer" page. Click one by its
  ref.
- Press `Control+a`, with a small letter. `Control+A` reaches the desktop as Ctrl+Shift+A.
- The first page takes some seconds, while the desktop starts.
- A hand-back, a lapsed ask, and a click or a command that waited for the hand-back each start a
  turn. Queue a reply for each one first.
- After you reload the page, press "Take over" again, or the assistant gets the desktop back a
  minute later.
- Without `NIXIE_VERIFY_COMPUTER`, nixie has no computer. You see that on the page, and each
  scripted step fails.
