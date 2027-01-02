# calls

The user calls a thread from a browser and talks out loud with one of its agents. An agent can also
ring the user. The call goes on while the user changes pages. A report of the call goes into the
thread afterwards.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- setup: on `/call-settings`, choose an account and a voice. Allow live speech on that account to
  start calls. The cost stays unknown until you set a rate. Change the account or the model and
  check that "Dollars a minute" clears. Change it back and check the saved price.
- disconnect: press "Disconnect" on an account. Check that you can read what stops, then press
  "Keep" to stay connected.
- incoming calls: change "Do not disturb" in "Session controls". Check the switch in "General" and
  "Call settings". A draft change to the voice should survive the switch.
- call: "Call", the phone button at the top of a thread, connects. The page then shows the time,
  "Mute", "Hang up" and "Transcript". With several agents in the thread, "Call" asks who. While live
  speech is off, or a call runs for another thread, it starts nothing and opens a note that says
  why, with a link.
- bar: during a call, visit another page in the same tab. Check the call status and agent name when
  available. Press "Mute". Press "Back to the call" to return to the thread. Check that the
  microphone stays muted.
- ring: follow the notice to the ringing agent's thread. Look for the caller and time left to
  answer. Press "Answer" or "Decline".
- transcript: press "Transcript" on the call or its report. Use "Show more" for later lines or "Show
  earlier words" during the call. Press "Read full line" on a shortened line. To erase a line, open
  "Line actions", press "Forget", then "Forget for good". Reload and check the marker.
- call log: during a call, open "Call log actions" and press "Mark interruption". Visit another
  page, return with "Back to the call" and check the count. Press "Save call log" and check that the
  download starts. Can't be driven: the browser reports the name and URL but can't read the file.
- quiet hours: nixie still rings during quiet hours and flags the timing in the tool result.
- refused ring: nixie refuses to ring if no browser has notices on, "Do not disturb" is on, a call
  is in progress, or live speech is unavailable.
- opening: nixie sends the recent chat of the call's thread to the speech model as background. For
  an agent with shared memory, the instructions end with the memory index, unless there is no active
  memory or the index is turned off.
- brief: the call's thread passes words to the call that goes on.
- tools: the assistant can search the shared tool catalogue on a call. A card it raises waits on
  `/approvals`, and pops up on every other page of each open browser.
- reconnect: the call shows "Reconnecting" while nixie or the speech service is unavailable. When
  the call resumes, nixie sends recent chat again, along with the call so far, and reads the memory
  index afresh.
- forget: forget a spoken line during the call. You can keep speaking in the same session.
- refused by a rule: a rule that denies the speech service ends the call within a minute.
- locked: a browser that locks by itself keeps "Mute" and "Hang up" on its cover. "Lock now" asks
  first, because it ends the call.
- cost: `/spending` shows what the minutes of calls cost. A minute with no price set shows as an
  unknown price.
- After a call the agent gets a report. For a summary, the conversation account needs permission to
  receive call transcripts. Without it, the user can read why on the transcript page.
- sound: what the user hears. Can't be driven: the test browser's microphone is silent, and nothing
  listens to its speaker.

## How a user reaches it

- Open "Call settings" in Tinker to connect the speech service and choose a voice.
- Open a thread and press "Call".
- Ask in a thread to be rung, then open the notification.

## How to drive it

On `local`, open `/call-settings`, expand "Connect an account" and press "Connect" beside xAI by
ref. Follow the [account setup](feature-models.md#connect-an-account) with the speech stand-in's
key. Pick the live speech model by ref before saving.

```wringer
bun verify browser type --label 'Account name' --value 'Hillside'
bun verify browser type --label Key --value a-stand-in-speech-key
bun verify browser check --role checkbox --name 'Allow live speech'
bun verify browser snapshot
```

Press "Save the key". Check the selection under "Settings". To check the assistant's approval
instead, leave live speech off. Ask for it with `calls_allow` and the account's `connectionID`.
Check the [card](feature-approvals.md) for the destination and what the call sends.

Leave the rate blank for an unknown charge, then compare it with a zero or positive rate.

```wringer
bun verify browser type --label 'Dollars a minute' --value 0.08
bun verify browser click --role button --name Save
```

Start a call from the conversation on `/`, open another page from the main navigation, and speak. To
raise a card, first save a rule that asks before the tool's effect, as the
[rules map](feature-rules.md) says:

```wringer
bun verify browser goto /
bun verify browser click --role button --name 'Call'
bun verify browser snapshot --until-text 'Connected'
bun verify browser click --role link --name Stuff
bun verify browser click --role link --name Notebook
bun verify action speak --text 'Note the garlic.' --tool '{"name":"notebook_write","input":{"title":"Garlic","body":"Two beds."}}' --reply 'It is noted.'
```

To search on a call, save the search key before you start it, as the [web map](feature-web.md) says.
Speak once for the search and once more to open its first hit.

```wringer
bun verify action speak --text 'Look for the spring tides.' --tool '{"name":"web_search","input":{"query":"spring tides"}}' --reply 'I found two.'
bun verify action speak --text 'Open the first.' --tool '{"name":"web_fetch","input":{"linkID":"L1"}}' --reply 'I read it.'
```

To check tool reach, ask about costs during a call. Find the spending tool with `tool_search` before
using it with `tool_call`. Read the search and the spending result in the speech session.

```wringer
bun verify action speak --text 'What did nixie cost?' --tool '{"name":"tool_search","input":{"query":"spending_read"}}' --reply 'I found the spending tool.'
bun verify action speak --text 'Read the spending totals.' --tool '{"name":"tool_call","input":{"name":"spending_read","input":{}}}' --reply 'I checked spending.'
bun verify speech sessions
```

To pass a brief, queue it and send a message as the [chat map](feature-chat.md) says. Then list what
the speech service was told and what each tool gave back:

```wringer
bun verify action script-reply --call-brief 'The gate is at the back.' --text 'I passed it on.'
bun verify speech sessions
```

To check what a call opens with, send a chat message, as the [chat map](feature-chat.md) says. Then
start a call, run `bun verify speech sessions` before you call any tools, and look for the message
in the background.

To check the memory index, save a memory from a chat turn, as the [memory map](feature-memory.md)
says. Give it a short line that differs from its text. Then start a call and run
`bun verify speech sessions`. Check that the latest session's instructions end with the index, and
that the index holds the short line and leaves out the memory's full text.

To see the call come back, take the speech service away for a few seconds. Then restart nixie with
`advance-clock --off`:

```wringer
bun verify action speech-service --state off
bun verify action speech-service --state on
bun verify action advance-clock --minutes 1 --off
```

After the call reconnects, run `bun verify speech sessions` again. Read the latest session's
instructions. In its background, check that recent chat comes before the lines and tool results from
the call.

To end a call by a rule, write one that refuses `calls.*` at the place
`origin https://api.grok.com`, as the [rules map](feature-rules.md) says. Open `/rules/new` through
the links in the navigation, so the call goes on. A minute later, run this query to read how the
call ended and how many minutes it was charged for, then press "Retire" on the rule:

```wringer
bun verify db query "select state, ended_by, minutes from calls_calls order by opened_seq desc limit 1"
```

Before pressing "Hang up" or "Stop live speech", queue a reply for the report with
`action script-reply --text`. If somebody spoke and the conversation model can summarise the call,
queue the summary first. "Test model" can summarise calls.

To check the missing permission, use the
[OpenRouter stand-in](feature-models.md#checks-that-need-local) for conversation only. Speak on the
call. Queue only the report reply and stop live speech on the account that carries the call. Open
"Transcript" from the report. Check the reason beside the words and the events for this call.

```wringer
bun verify db query "select state, ended_by, minutes, summary_reason from calls_calls order by opened_seq desc limit 3"
```

To be rung, turn notices on as the [notifications map](feature-notifications.md) says. Queue the
ring, and send a message in the conversation. Read the ID of the newest call, and open
`/?ring=<call_id>`, or `/threads/<thread_id>?ring=<call_id>` for a ring from another thread. Before
you press "Answer", queue a reply, because the answer wakes the agent that rang:

```wringer
bun verify action script-reply --call-ring 'The frost comes tonight.' --text 'I rang you.'
bun verify db query "select call_id, state, ended_by from calls_calls order by opened_seq desc limit 1"
```

To miss a ring, run `bun verify action advance-clock --minutes 1`. The page at its link then shows
"The call went unanswered." To have a ring refused, turn on "Do not disturb" on `/call-settings`
first.

Set quiet hours to cover the current time as the [notifications map](feature-notifications.md)
describes. Request a ring four times as above. Open each ring's link and decline the call before
requesting the next one, because nixie refuses to ring while a call is ringing or going on. Check
the quiet-hours flag in `bun verify model input` and find the delivered ring in the app stream
described in the notifications map. Then turn on "Do not disturb" and check the refusal in the next
model input.

## Gotchas

- Allow live speech on an account before you start a call. If you leave the price blank, you can
  still call, but "Spending" shows an unknown cost. After you change the account or the model, enter
  the new price even if both models cost the same.

- `browser goto` loads the page again, and the new page doesn't carry the call. Change pages with
  the links in the navigation while a call goes on.
- To check the locked browser during a call, set "Minutes of inactivity" to 1 on `/this-browser`.
  Start a call and leave the page alone for over a minute. Keep the clock running at real speed
  because moving it without `--off` drops the browser's connection.
- After a call, press "Close" to bring back "Call".
- If `action speak` fails because no call is open, start a fresh test build before checking again.
  The failed command leaves its replies queued for the next call.
- Only `local` has the stand-in for the speech service.
