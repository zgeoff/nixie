# chat

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- turn: the "Conversation" list shows the message after "You", then the reply after "nixie ·
  assistant".
- tool-calls: while the agent works, open the line of tools in the conversation. After a reply,
  press the counts below it and expand the tool count. Open a call to read its input and result.
  Press "Show all" to expand clipped text. Open a search to check which tool the agent looked for.
  Open a memory, place or skill change to check its details. Reload and open the same reply again.
- reply details: press "Inspect model input" to read what the model received. Switch between "Show
  raw turn record" and "Show reply details". Use "Earlier" and "Later" to compare replies without
  closing the panel.
- scripts: open a JavaScript call and read the recorded input while the formatter loads. When the
  formatting changes, press "Show original" and "Show formatted" above the code. Check that the
  result stays the same. If the formatter fails or leaves the code unchanged, expect no button.
- memories: when a turn was shown memories, its line counts them. Open the line to see the list.
- cut-in: when you send a message while the assistant writes, that answer ends. The words it had
  stay under a name that ends in "· unfinished", until you reload or leave the page. "This turn was
  interrupted." stands below them, and the next turn answers. While a tool runs, the message waits
  for the tool to finish.
- interrupt: while a turn runs, look for "Interrupt" beside "Send". A page that you open partway
  through the turn shows it too. Press it, and the page shows "This turn was interrupted." below any
  words of the answer it had shown. Your next message starts a turn. In a thread with several
  agents, each agent that works has a button of its own, such as "Interrupt Wren".
- live work: press "Show what nixie is doing" to check work without moving the conversation. Open
  "Recent files" to see a picture, or "Upcoming" to follow a schedule. An active
  [computer](feature-computer.md) appears here without waking the assistant. "Watch live" can wake a
  sleeping computer. Press Escape to close the window. Open an active thread or follow "See all
  activity" to Gossip.
- options: open "Options" to inspect model input, show transcript records, start fresh, pause or
  stop this thread, or cancel outgoing sends and timers. Press "Options" again to close the menu. To
  change a model, open "Participants" and choose a model beside an agent.
- heartbeat: under "Heartbeat" in "Options", enter minutes and press "Save". Each agent in the
  thread then gets a turn of its own once it has been idle that long. Clear the field and press
  "Save" to turn it off.
- messages between agents: open "General" in "Tinker" or follow "Thread settings" from "Threads".
  Read how many times agents can wake each other in a row. Enter a different whole number. Use 0 for
  no limit. Press "Save". If nixie asks for approval, follow the link to "Approvals". After a
  change, reload `/thread-settings` to check the saved number. If another tab changes the limit,
  check the current limit above the field.
- pause: open "Options" and press "Pause thread". Check that your messages wait until you press
  "Resume thread". The pause holds every agent in this thread and leaves other threads alone. When
  all of nixie is paused, press "Resume thread" to let this thread continue. After a restore, press
  "Resume nixie" on the banner.
- stop: beside "Pause thread", press "Stop now". Press "Stop thread" to confirm or "Cancel" to
  change nothing. Check that nixie interrupts every agent's running turn and pauses the thread. Look
  for "Paused" and "Resume thread" before and after a reload. Check that the timers and queued sends
  remain.
- cancel: open "Options" and press "Cancel" beside the outgoing send or timer. Check that only sends
  and timers for the current thread appear. The list excludes sends that have started and triggers
  that wait for something other than a time, such as an email.
- sent-file: a file that the assistant sends shows under the reply it came with. Send one as the
  [files map](feature-files.md) says.
- Markdown: send `**Proof**` followed by a second line. Check that "Proof" is bold and the line
  break stays. Open "Message actions" beside the sent message. Press "Show original" to read the
  stars, then reopen the menu and select "Show formatted". Check tables and fenced code in both
  messages and replies.
- plain-words: read a message from an outside source, such as an email. Check that `12*34*56` keeps
  its stars and that links show their addresses.
- trigger-note: follow the [triggers map](feature-triggers.md) to set a trigger. After it fires,
  check that its note stays out of the conversation. Turn on "Transcript records" in "Options" to
  read the note.
- from another thread: read who wrote the message and follow the link to its source thread.
- crash: when nixie dies in the middle of a turn, it goes on with that turn once it runs again. An
  open page loses "Interrupt" when the turn ends, with no reload.
- failed-turn: when the model gives no answer, read why in the message after "nixie · conversation".
  In any thread, press "Retry" in the alert above the composer. When several agents take part, each
  agent that failed has an alert with its name and its own "Retry". A retired agent has neither.
- forget: open "Message actions" for a message or reply and press "Forget". Read what text stays,
  then choose "Forget for good" or "Keep". A forgotten message stays in the list as "— forgotten".
  Open "Tool actions" on a call and press "Forget" to erase its input and result. Check the
  transcript separately because it can still hold both.
- forget-asked: the assistant can ask to forget a message, or a tool call of its own. A card on
  "Approvals" asks you first. Once you approve it, the conversation shows "Removed a message of
  yours at nixie’s request." Type the curved apostrophe when you wait for that text.
- start-fresh: in any thread, open "Options" and press "Start fresh", or ask the assistant to start
  fresh. After a press, the list shows the line "Started fresh at" with the time, and the next turn
  of each agent in the thread reads none of the messages before it. The button is off with no
  messages, right after a fresh start, and while "Interrupt" shows.
- composer: the textbox "Message", the button "Send", and "+". Press "+" for "Photos", "Camera",
  "Recording", "File" and voice typing. What you paste or drop reaches the model marked as pasted.
  Can't be driven: the commands can't paste or pick a file.
- switch: in "Options", turn on "Transcript records". Check that each record from the model's
  transcript appears in its place in the conversation. Reload and check that the setting stays on.
  If nixie kept a copy of a request, press "Download the copy of this request" under its record to
  save the copy.
- link: open `/?message=` with a message's long ID, and the conversation opens at that message,
  however many earlier pages it has to load. When you open a dead link, the page says that the
  message isn't in the conversation.
- hidden-tab: a hidden tab keeps its live stream open on HTTP/2 and HTTP/3. On HTTP/1 or when the
  browser reports no protocol, it closes the stream to free a connection. When the browser suspends
  the page, the stream closes on every protocol. When the user returns to the tab or uses Back, the
  page reads what it missed. "Forget" is off until the page has read the new and the forgotten
  messages. "Start fresh", "Interrupt" and "Retry" are off until it has also read how the last turns
  ended. The user can still send messages immediately. When buttons stay off for more than a second,
  "Catching up…" appears in the header. If the page can't reach nixie, a notice replaces "Catching
  up…". Can't be driven: the commands can't take a tab off screen, and the browser they drive keeps
  no page for Back.

## How a user reaches it

- Press "Yap" for the original conversation. On a phone, press "Browse threads" to see the list.
  Choose a recent thread or press "All threads". Type into "Message" and press "Send".
- Pin a thread and reload in the same browser. Reopen it under "Pinned", then unpin it and find it
  by title.
- In a thread, press "Rename thread" beside the title. Enter a single line of up to 120 characters
  in "Thread title". Press "Save" in the dialog. Find the same thread by its new title.
- Open "New thread" in "All threads". Type the first message. Pick an agent and model or keep the
  defaults. Visit another page in the app. Return to "New thread" in the same tab. Check the
  message, agent and model. If a choice is no longer available, pick another. Press "Start thread"
  to send.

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

To see a tool call, open a thread from the original Conversation. Use `--say-first` for the words
before the call. Queue a reply to the opening message too. Give both replies the same text because
either thread can take either reply.

```wringer
bun verify action script-reply --say-first 'I will open a thread.' --tool-calls '{"calls":[{"name":"threads_create","input":{"message":"Find the trail markers."}}]}' --text 'I am on it.'
bun verify action script-reply --text 'I am on it.'
bun verify action post-message --text 'Open a thread for the trail markers.'
```

If you see an approval card, close any open reply details. Queue the same reply once more before
pressing "Post" because the approval starts another turn in the original thread.

Open the new thread under "All threads". Take its ID from the address and follow the link on its
first message back to the sender.

To write from the first thread into the one you opened, use `threads_send` with its `threadID` and a
`message`. Before you send the message that drives the call, queue a reply for the receiving thread,
with the same text as the calling thread's reply.

To open a thread later, call `threads_schedule` with a `message` and `when`. For one time, pass
`when: { at: "<future ISO 8601 time>" }`. Wait for the schedule to be saved, queue a reply for the
opening message and move the clock to the due time with `action advance-clock --minutes`. Open the
new thread and read its first message and the agent's reply.

Read what the model was sent with `bun verify model input`, or count the requests that hold a text:

```wringer
bun verify model received --text 'Where did the heron go?'
```

To see a failed turn, send a message with no reply queued. Then queue a reply, and press "Retry".
With several agents, press the "Retry" under the failed agent's name.

To cut in on an answer, hold a reply open, and queue the reply to the message that cuts in:

```wringer
bun verify action script-reply --text 'The heron left at dawn.' --hold-seconds 60
bun verify action script-reply --text 'The egret stayed.'
bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron left at dawn.'
bun verify browser type --role textbox --name Message --value 'And the egret?'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'This turn was interrupted.'
```

To interrupt a turn while the model writes, hold a reply open in the same way and press "Interrupt".
To interrupt one while a tool runs, make a tool call that lasts. Start the test build with
`NIXIE_VERIFY_CODE=1`, which needs Docker. Queue a program that sleeps, and press "Interrupt" while
it runs:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"sleep 40"}' --text 'The long program is done.'
bun verify browser type --role textbox --name Message --value 'Run the long program.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'button "Interrupt"'
bun verify browser click --role button --name Interrupt
bun verify browser snapshot --until-text 'This turn was interrupted.'
bun verify conversation turn
```

To check a heartbeat, start a second thread, so its agent has had a turn there:

```wringer
bun verify action script-reply --text 'I found the markers.'
bun verify browser goto /threads/new
bun verify browser type --role textbox --name Message --value 'Find the trail markers.'
bun verify browser click --role button --name 'Start thread'
bun verify browser snapshot --until-text 'I found the markers.'
```

Queue the heartbeat's reply, set the wait under the thread's "Options", and move the clock past it:

```wringer
bun verify action script-reply --text 'Nothing new on the trail.'
bun verify browser click --text Options
bun verify browser type --role textbox --name 'Minutes between heartbeats' --value 15
bun verify browser click --role button --name Save
bun verify action advance-clock --minutes 16
bun verify browser snapshot --until-text 'Nothing new on the trail.'
```

Check that the original conversation has no new turn. An agent that has already been idle for the
wait gets its heartbeat as soon as you save. To check that it is off, clear the field, save, move
the clock on with no reply queued, and check that the thread gets no new turn.

To stop the conversation, open "Options". Press "Stop now", then "Stop thread". Read the event that
nixie stored.

```wringer
bun verify browser click --text Options
bun verify browser click --role button --name 'Stop now'
bun verify browser click --role button --name 'Stop thread'
bun verify browser snapshot --until-text 'button "Resume thread"'
bun verify db query "select kind, clear from events_log where kind = 'conversation.stopped' order by seq desc limit 1"
```

While the thread is stopped, queue a reply and send a message. Check that no reply arrives. Press
"Resume thread" and read the reply. To check a pause, repeat with "Pause thread" and "Resume
thread".

To cancel a timer, queue a reply that sets one, and send a message. Read the conversation's triggers
before and after you cancel it, and check that the timer's row is gone:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"triggers_set","input":{"when":{"on":"time.repeats","match":{"schedule":{"repeat":{"frequency":"hourly"}}}}}}]}' --text 'I will look every hour.'
bun verify browser type --role textbox --name Message --value 'Look at the pond every hour.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'I will look every hour.'
bun verify db query "select trigger_name from threads_waits where target_id = 'conversation'"
```

```wringer
bun verify browser click --text Options
bun verify browser click --text 'Cancel'
bun verify browser snapshot --until-text 'Timer cancelled.'
bun verify db query "select trigger_name from threads_waits where target_id = 'conversation'"
```

To cancel a queued send, use `local`, where a stand-in takes the mail. nixie sends 4 mails at once,
so a fifth waits in the queue while the stand-in is silent. Connect the mailbox as the
[mail map](feature-mail.md) says, and run `action answer-sends --as taken-in-silence`. Queue one
reply whose `--tool-calls` makes 5 `mail_send` calls, each to a different unknown address, and send
a message. Queue 5 plain replies for the turns that your approvals can start. On `/approvals`, press
"Select all 5", then "Approve selected". Go to `/`, open "Options" and find the outgoing sends.

You have about a minute before nixie gives up on the first mails and sends the fifth. Press "Cancel"
beside the one send in the list, and wait for "Send cancellation recorded." Then run
`action answer-sends --as taken`. Read the state of each send until the fifth is `abandoned`, and
check that the fifth mail never reached the stand-in:

```wringer
bun verify db query "select send_id, state, attempts from kernel_sends where operation = 'mail.send'"
bun verify mail service
```

To crash nixie in the middle of a turn, first send a message to use up any reply that an interrupted
turn left. Then queue and send the program that sleeps, as for "Interrupt". While the page shows
"Interrupt", end nixie with `kill -9`, as the [sign-in map](feature-sign-in.md) says. The harness
starts it again. Wait for the closing reply, and read that the page no longer shows "Interrupt".
Read in `conversation turn` how the call that was running ended, and that your message was answered
once.

To start fresh, send a message and wait for its reply. Read the conversation's newest message with
`db query "select seq, type from threads_messages where thread_id = 'conversation' order by seq desc limit 1"`.
Open "Options" and press "Start fresh", then run the query again until it gives a later `seq`, of
the type `conversation.startedFresh`. That message is your "Started fresh at" line, which the page
shows last in the list:

```wringer
bun verify browser click --text Options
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
Open "Message actions" beside the message and choose "Forget". Confirm and read the event again.

```wringer
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'forgotten'
```

First check that [request copies](feature-models.md) are available. To download a copy, press "Keep
for 24 hours" at `/models`. Go back to `/`, queue a reply and send a message. Then open "Options",
turn on the switch and press the button under the request's record:

```wringer
bun verify browser click --text Options
bun verify browser click --role checkbox --name 'Transcript records'
bun verify browser snapshot --until-text 'Download the copy of this request'
bun verify browser click --role button --name 'Download the copy of this request'
bun verify db query "select operation, state from kernel_actions where operation = 'models.read-copy'"
```

To let the assistant ask for a forget, find the item's short ID, such as with
`db query "select short_id from events_short_ids where subject_id = '<message ID>'"`. Queue
`action script-reply --text 'It is gone.' --forget '{"messageID":"<short ID>"}'`, or name a tool
call with `actionID`. Send a message, then queue one more reply for the turn that hears your answer.
Press "Forget" on the card at `/approvals`, and read the conversation again.

## Gotchas

- `conversation turn` reads only the records since `use --feature`, so run `use` before you send.
- When you interrupt a turn while its tool runs, the closing reply stays in the queue, and your next
  message takes it. A held reply has left the queue by the time you see its words.
- Read the words of an answer before you cut it off, because nixie stores whole replies only.
- To check that nixie told the model of a fresh start, count the requests that say so with
  `model received --text 'started afresh. Earlier history'`. `model input` prints only the newest
  message the model was sent, and nixie says it in an earlier one. Start the text at "started
  afresh", because the words before it hold the user's configured name, which differs on a preview.
- After a fresh start, nixie still tells the model, with the user's next message, how long ago the
  last turn and the user's last message were. When a tool call from before the fresh start ends
  later, such as one that waited for approval, the model still gets the result.
- Drive "Interrupt" with a program on `local` only, because a preview never runs the model's code.
