# computer

The assistant has one computer: a desktop with a browser and a terminal, which keeps its files and
its sign-ins. The user watches it live, takes it over for what only a person can do, and hands it
back.

Contents: [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- pages: the assistant opens a web page, reads it, and fills in and presses what is on it.
- links: the assistant opens or navigates a tab with a short link ID from the conversation.
- forms: the assistant can fill a password supplied in chat and submit a form that posts to another
  site. For a saved password, use the [account sign-in map](feature-sign-in-to-account.md).
- upload: the assistant puts a file from the conversation into a page's file picker. The page
  receives the file when the picker or form sends it.
- live connection: a page can send and receive messages over a WebSocket.
- card: when a rule asks before a press or a typed text, the user finds the site, the text and the
  control on the card. Only the card for a click on the screen has a picture.
- preview: open "Show what nixie is doing" in Yap. Check for a sleeping monitor before the first
  desktop action. During an action, look for the desktop without pressing "Watch live". The preview
  takes no input and leaves the assistant undisturbed. Only "Watch live" and "Full view" start a
  watch. When the installation has no computer, check for "No computer. Set up a sandbox host to add
  one." Reopen the window and check that Gossip lists no refusal from either time you opened it.
- live-view: the "Computer" page shows the desktop live. The user's keys and pointer do nothing
  there until they take over. The thread that asked, or else the thread that used the computer last,
  hears of the view opening and closing, each in a new turn.
- take-over: the user takes the desktop for that page with "Take over", and returns it with "Hand
  back". The same thread hears of the hand-back in a new turn. With no ask and no thread that used
  the computer, no thread hears of it.
- ask: the assistant asks the user to take over. The user reads the reason in a line on every page,
  which has its own "Take over" button.
- shell: the assistant runs commands in the terminal, and writes, reads and exports files.

## How a user reaches it

- "Show what nixie is doing" beside the conversation controls. Follow "Full view" to the computer.
- "Computer" in "Stuff", at `/computer`.
- "Take over" in the line that shows on every page while the assistant asks.
- Ask in the conversation for something on a web page.

## How to drive it

On `local`, build the computer image from the same worktree as the app with
`docker build -f guests/computer/Dockerfile -t computer:local .`. Run
`NIXIE_VERIFY_COMPUTER=computer:local bun verify up --restart` and set the variable again on each
later restart. Use only `tide-shop.example` and `tide-signin.example` because the test build can
send requests to other hosts on the public web. Use invented accounts and files.

Check the preview before you start a live watch. While a desktop action waits for your approval,
open the work window in Yap and take a screenshot. Close it and check `bun verify conversation turn`
for an unexpected new turn. Leave the request waiting until you have checked that the same desktop
appears when you reopen the window.

To check which thread hears, have a second thread use the computer last, then take over and hand
back, and read both threads. To open a second thread, follow the [chat map](feature-chat.md).

Queue a reply for each turn. They start in order when you send a message, answer the card, open the
live view, hand back the desktop and close the live view. For each `--computer` step, name the tool
in `use` and put its fields in `input`. For `control`, use the name from the assistant's latest read
of the page.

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

### HTTPS and links

Queue a terminal command and check the model's input for the shop's response. Use `-k` for the
shop's self-signed certificate.

```wringer
bun verify action script-reply --computer '[{"use":"run","input":{"command":"curl -ksS https://tide-shop.example/"}}]' --text 'I reached the shop.'
```

Invent a 12-character value with mixed-case letters and digits. Add it as the `token` query
parameter to the shop's address, then open the address in the browser and read the page.

To open a link from mail, use the [mail map](feature-mail.md) to deliver and read fixture mail with
a link to the shop. Pass its `linkID` to `browser_open` or `browser_navigate` and check the
resulting page. Deny that host and try the link again. Check the refusal. Start fresh and check that
the old ID no longer resolves.

### Uploads, forms and WebSockets

Open `https://tide-shop.example/upload`. Attach a small invented file to a conversation message and
read its ID as the [files map](feature-files.md) shows. In a `--computer` step, use `browser_upload`
with `control` set to "File to upload" and `input.fileIDs` set to an array with the ID. With the
shop unknown, check the card before allowing the upload. Press "Upload file" and check the filename
and byte count in the shop's receipt. With a rule that allows the same action, check that the file
reaches the shop without a card.

On a fresh test build, open `https://tide-shop.example/password-check`. Use `browser_fill` to fill
"Username" with `reed` and "Password" with `lantern-fern-47`. Read the form and check that the
password field comes back empty. Press "Sign in" with `browser_click` and check the receipt. Repeat
at `https://tide-shop.example/partner-sign-in` and check for the receipt at `tide-signin.example`.

Open `https://tide-shop.example/live` and read the page until you see that it received a WebSocket
message.

## Gotchas

- If the guest image predates previews, open "Watch live" to see the desktop.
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
