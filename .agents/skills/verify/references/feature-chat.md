# chat

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message.

## Sub-features

- turn: the "Conversation" list shows the message after "You", then the reply after "nixie ·
  assistant".
- tool-calls: while a turn runs, a collapsed group such as "Used 1 tool" stands above the reply.
- stop: while a turn runs, the button "Stop" stands beside "Send". A page that you open partway
  through the turn shows it too. A stopped turn says "You stopped this turn."
- crash: when nixie dies in the middle of a turn, it goes on with that turn once it runs again. An
  open page loses "Stop" when the turn ends, with no reload.
- failed-turn: when the model gives no answer, a message after "nixie · conversation" says why, and
  an alert with the button "Retry" stands above the composer.
- forget: each message and reply has a "Forget" button. When you press it, nixie says what text
  stays, and asks you to choose "Forget for good" or "Keep". A forgotten message stays in the list
  as "— forgotten".
- start-fresh: the button "Start fresh" stands in a row of its own above the messages. After a
  press, the list shows the line "Started fresh at" with the time, and the model's next turn reads
  none of the messages before it. The button is off with no messages, right after a fresh start, and
  while "Stop" shows.
- composer: the textbox "Message" and the button "Send".
- hidden-tab: a tab gets live updates only while it is on screen. When the user comes back to it, or
  returns to the page with Back, the page reads what it missed. "Forget" is off until the page has
  read the new and the forgotten messages. "Start fresh", "Stop" and "Retry" are off until it has
  also read how the last turns ended. A message the user sends goes at once. When buttons stay off
  for more than a second, the header says "Catching up…". When a read can't reach nixie, a notice
  says so in place of "Catching up…". Can't be driven: the commands can't take a tab off screen, and
  the browser they drive keeps no page for Back.

## How a user reaches it

- Open `/`, the "Conversation" link of the main navigation, type into "Message" and press "Send".

## How to drive it

Queue the reply first, then send the message the way a user does, and read the records the turn
wrote. `data.records` holds your message, then the reply:

```wringer
bun verify action script-reply --text 'The heron left the pond at dawn.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron left the pond at dawn.'
bun verify conversation turn
```

To see a tool call, queue a reply that makes one, such as a reminder, and send a message. The
records name each tool the turn called, and how the call ended:

```wringer
bun verify action script-reply --text 'I will remind you.' --reminder '{"text":"Feed the heron","inMinutes":600}'
bun verify browser type --role textbox --name Message --value 'Remind me to feed the heron.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will remind you.'
bun verify conversation turn
```

Read what the model was sent with `bun verify model input`, or count the requests that hold a text:

```wringer
bun verify model received --text 'Where did the heron go?'
```

To see a failed turn, send a message with no reply queued. Then queue a reply, and press "Retry".

To stop a turn, make one that lasts. Start the test build with `NIXIE_VERIFY_CODE=1`, which needs
Docker. Queue a program that sleeps, and press "Stop" while it runs:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"sleep 40"}' --text 'The long program is done.'
bun verify browser type --role textbox --name Message --value 'Run the long program.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'button "Stop"'
bun verify browser click --role button --name Stop
bun verify browser snapshot --until-text 'You stopped this turn.'
bun verify conversation turn
```

To crash nixie in the middle of a turn, first send a message to use up any reply that a stopped turn
left. Then queue and send the same program. While the page shows "Stop", end nixie with `kill -9`,
as the [sign-in map](feature-sign-in.md) says. The harness starts it again. Wait for the closing
reply, and read that the page no longer shows "Stop". Read in `conversation turn` how the call that
was running ended, and that your message was answered once.

To start fresh, send a message and wait for its reply. Read the conversation's newest message with
`db query "select seq, type from threads_messages where thread_id = 'conversation' order by seq desc limit 1"`.
Press "Start fresh", then run the query again until it gives a later `seq`, of the type
`conversation.startedFresh`. That message is your "Started fresh at" line, which the page shows last
in the list:

```wringer
bun verify browser click --role button --name 'Start fresh'
bun verify browser snapshot
```

Once the page shows your line, queue another reply, send another message, and read what the model
was sent for it:

```wringer
bun verify action script-reply --text 'Good evening.'
bun verify browser type --role textbox --name Message --value 'Hello again.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'Good evening.'
bun verify model input
```

To forget a message, find it in `data.records` of `conversation turn`, and read its event in the log
with
`db query "select kind, erased, payload is null as is_empty from events_log where seq = <sequence>"`.
Press the message's "Forget" by ref, then "Forget for good", and read the same event again:

```wringer
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'forgotten'
```

## Gotchas

- `conversation turn` reads only the records since `use --feature`, so run `use` before you send.
- A turn you stop leaves its closing reply in the queue, and your next message takes it.
- The tool group goes from the page after a reload. Read the turn's calls in `conversation turn`.
- Only the user can forget a message or start fresh: the model has no tool for either, so no
  scripted reply can do either.
- `model input` prints only the newest message the model was sent. nixie tells the model of a fresh
  start in an earlier message, so count the requests that hold its words with
  `model received --text 'because your human started afresh'`.
- After a fresh start, nixie still tells the model, with the user's next message, how long ago the
  last turn and the user's last message were. When a tool call from before the fresh start ends
  later, such as one that waited for approval, the model still gets the result.
- On `preview`, wait for the turn to end with
  `browser snapshot --wait-ms 60000 --until-no-text 'button "Stop"'`, and judge the reply by reading
  it. When no reply stands under your message yet, run the command again. A preview never runs the
  model's code, so drive "Stop" with a program on `local` only.
