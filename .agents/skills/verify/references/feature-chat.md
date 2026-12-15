# chat

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message. The user can
also attach audio: the model listens to the file with the `audio.listen` tool, for the first
question and for a follow-up.

## Sub-features

- Tap “I have company” to tell the assistant when other people are around. When you turn the switch
  on or off, nixie wakes only the main conversation. The assistant can finish silently.
- turn: the "Conversation" list shows the message after "You", a collapsed group with the turn's
  details, then the reply after "nixie". The spinner "nixie is working" shows while the turn runs.
- turn-details: the collapsed group names the session, the tools the turn called, its token count
  and its time. Expanded, it holds the groups "Step", "Context" and "Tools", which shows each call's
  input and result.
- transcript-switch: the conversation's header holds the checkbox "Show what the model was sent",
  unticked by default. Ticked, the "Step" line of each turn on the loop harness also names the
  records of what the model was sent, such as `transcript_opened` and `request_started`. The box
  keeps its state on the device across a reload.
- tool-search: before the model calls a deferred tool, it calls `tool.search`, whose result loads
  that tool. A tool is deferred unless its definition sets `loaded`. The search and the call are
  separate steps, and each step is a collapsed group of its own between the message and the reply.
  The search's group comes first, with a line such as "tool search: task list definitions", then the
  group of the deferred tool's call.
- kept-reply: on the loop harness, a reply that nixie stored before a step was interrupted shows as
  sent, with no "Not sent" label.
- overflow: when the model API refuses a request for its size, nixie opens a new transcript and
  sends the request again, and the turn's group shows the line "session rebuilt from the log · the
  request overflowed the model window". If the first request on that transcript overflows too, the
  conversation waits for you, and its step error names the profile and its `context_window`. You
  can't drive this path on any target: the scripted model on `local` never refuses a request for its
  size, so name it in `done` as a path you could not drive.
- audio: an audio message shows an "Audio" list under its text, with each file's name and length.
  The turn's details name each listen call with its question.
- forget: each message and reply has a "Forget" button, which erases it from the conversation.
- composer: the textbox "Message", the buttons "Camera", "Photos", "Audio" and "Send", and "Turn on
  voice typing".

## How a user reaches it

- Open the main conversation and tap “I have company” beside the transcript checkbox.
- Open `/`, the "Conversation" link of the main navigation, type into "Message" and press "Send".
- Press "Audio" and choose a file, then send the message.

## How to drive it

On `local`, start with “I have company” off. Queue a reply before each tap. Check what the model
received before and after the change.

```wringer
bun verify browser goto /
bun verify model received --text 'has company'
bun verify action script-reply --text 'The kettle is on.'
bun verify browser click --role switch --name 'I have company'
bun verify browser snapshot --until-text 'The kettle is on.'
bun verify model received --text 'has company'
bun verify db query "select payload from records where kind = 'conversation.surroundings' order by sequence desc limit 1"
```

Reload the page and check that the switch matches the saved choice. To test turning the switch off,
queue a different reply. Search for “turned off ‘I have company’” before and after the tap.

On `local`, queue the reply first, then send the message the way a user does, and read the records
the turn wrote. `data.records` holds your message, then the reply:

```wringer
bun verify action script-reply --text 'The heron left the pond at dawn.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron left the pond at dawn.'
bun verify conversation turn
```

To see a search, queue a reply that calls a deferred tool, such as `task.list_definitions`. The
scripted model calls `tool.search` first, then the tool the search loaded. It skips the search for a
tool that an earlier search in the conversation loaded. When an earlier turn called the tool, run
`up --restart` first: the fresh start has an empty conversation, with no tool loaded. The query
reads only the tool calls after your last message:

```wringer
bun verify action script-reply --text 'No task is defined yet.' --mcp-call '{"tool":"task.list_definitions","input":{}}'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Which tasks can you run?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'No task is defined yet.'
bun verify db query "select kind, json_extract(payload, '$.tool') as tool from records where thread = 'conversation' and kind = 'tool_called' and sequence > (select max(sequence) from records where thread = 'conversation' and kind = 'owner_message') order by sequence desc"
```

Expect: under your message, the turn shows a collapsed group whose line holds "tool search: task
list definitions", then one whose line holds "task list definitions", then the reply. The query's
rows show `task.list_definitions`, then `tool.search`, newest first.

Attach audio on `local`. A browser that `bun verify` drives can't choose a file, so the test build
drops a 60 second MP3 named `harbour.mp3` onto the message box when the browser presses
Control+Shift+Y. Queue the listen turn first:

```wringer
bun verify action listen-to-audio --question 'What is in this recording?' --text 'It holds the sound of a harbour.'
bun verify browser press Control+Shift+Y
bun verify browser snapshot --until-text 'harbour.mp3'
```

Then type and send the question as above, and wait for the reply with
`browser snapshot --until-text`, giving an audio turn 30 s. For a follow-up, queue
`action listen-to-audio` with `--from 0:30 --to 1:00` and send a second question. Read each listen
call's outcome beyond the page:

```wringer
bun verify db query "select kind, payload from records where kind = 'tool_result' order by sequence desc limit 2"
```

On the first turn of a transcript, nixie writes `transcript_opened`, `input_added`,
`request_started` and `message`. On a later turn of the same transcript, nixie writes the same
records except `transcript_opened`. A run keeps the rows of earlier checks, so read the line of the
turn you sent. Open the turn's group, then its "Step" group, and read its line with the box unticked
and ticked. nixie writes `request_ended` only for a request that gets no answer. To see one, send a
message with no reply queued, which fails the turn, as [Drive this app](../SKILL.md#drive-this-app)
says.

For a kept reply, run `bun verify up --restart`, and queue an answer that nixie keeps with
`action script-kept-reply-kill`. The action kills nixie once the step stores that answer.
`bun verify` then starts nixie again, and nixie ends the killed step as interrupted:

```wringer
bun verify sign-in
bun verify use --feature chat
bun verify action script-kept-reply-kill --text 'I have watered the beans.' --closing 'The beans are done for today.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Water the beans, then tell me the time.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The beans are done for today.'
bun verify db query "select sequence, kind from records where thread = 'conversation' order by sequence desc limit 20"
```

Expect: the page still shows "I have watered the beans." The last `model.reply` precedes
`task.step_interrupted`. Check that the log contains no record voiding that reply.

## Gotchas

- `conversation turn` reads only the records since `use --feature`, so run `use` before you send.
- The test build's listener repeats the question it was asked, so the turn's details name your
  question.
- On `preview`, wait for the spinner to go with
  `browser snapshot --wait-ms 60000 --until-no-text 'progressbar "nixie is working"'`, and judge the
  reply by reading it. The audio path needs the test build, so it runs on `local` only.
