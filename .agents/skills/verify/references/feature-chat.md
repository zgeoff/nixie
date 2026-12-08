# chat

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message. The user can
also attach audio: the model listens to the file with the `audio.listen` tool, for the first
question and for a follow-up.

## Sub-features

- turn: the "Conversation" list shows the message after "You", a collapsed group with the turn's
  details, then the reply after "nixie". The spinner "nixie is working" shows while the turn runs.
- turn-details: the collapsed group names the session, the tools the turn called, its token count
  and its time, such as "conversation · no tools · 10 / 200k · 0.0s". Expanded, it holds the groups
  "Step", "Context" and "Tools <n>", which shows each call's input and result.
- audio: an audio message shows an "Audio" list under its text, with each file's name and length,
  such as "harbour.mp3 · 1:00". The turn's details name each listen call, as "audio listen:
  <question>".
- forget: each message and reply has a "Forget" button, which erases it from the conversation.
- composer: the textbox "Message", the buttons "Camera", "Photos", "Audio" and "Send", and "Turn on
  voice typing".

## How a user reaches it

- Open `/`, the "Conversation" link of the main navigation, type into "Message" and press "Send".
- Press "Audio" and choose a file, then send the message.

## How to drive it

On `local`, queue the scripted model's reply first, then send the message the way a user does, and
read the records the turn wrote:

```wringer
bun verify action script-reply --text 'The heron left the pond at dawn.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
bun verify browser click --role button --name Send
bun verify conversation turn --message 'Where did the heron go?' --reply 'The heron left the pond at dawn.'
bun verify browser snapshot --until-text 'The heron left the pond at dawn.'
```

Attach audio on `local`. A browser that `bun verify` drives cannot choose a file, so the test build
drops a 60 second MP3 named `harbour.mp3` onto the message box when the browser presses
Control+Shift+Y. Queue the listen turn first; give an audio turn 30 s:

```wringer
bun verify action listen-to-audio --question 'What is in this recording?' --text 'It holds the sound of a harbour.'
bun verify browser press Control+Shift+Y
bun verify browser snapshot --until-text 'harbour.mp3'
```

Then type and send the question as above, and read it with `conversation turn --wait-ms 30000`. For
a follow-up, queue `action listen-to-audio` with `--from 0:30 --to 1:00` and send a second question.
Read each listen call's outcome beyond the page:

```wringer
bun verify db query "select kind, payload from records where kind = 'tool_result' order by sequence desc limit 2"
```

## Gotchas

- On `local`, a message with no queued reply waits for one, and the turn never ends. Queue the reply
  before you press Send.
- `conversation turn` reads only the records since `use --feature`, so run `use` before you send.
- The test build's listener repeats the question it was asked, so the turn's details name your
  question.
- On `preview`, the real model writes the reply: wait for the spinner to go with
  `browser snapshot --wait-ms 60000 --until-no-text 'progressbar "nixie is working"'`, and judge the
  reply by reading it. The audio path needs the test build, so it runs on `local` only.
