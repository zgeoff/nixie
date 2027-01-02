# triggers

The user can ask an agent to watch for an event or a time. When it happens, nixie posts any note in
that thread and wakes the chosen agent or everyone there.

## Sub-features

- match: set a trigger with `triggers_set`, with the event and the fields it must match.
- platform issues: a trigger on `health.issue` wakes its thread when an issue starts and clears, as
  the [health map](feature-health.md#how-to-drive-it) says.
- list: get the trigger's ID and state from `triggers_list`.
- stop: use `triggers_stop` to end future deliveries.
- To see a trigger's note and who set it, open "Options" in its thread and turn on "Transcript
  records". nixie sends no phone notification.
- recipient: without `agentID`, every agent in the thread receives the news, including agents who
  joined later. With `agentID`, only the chosen agent does. Removing that agent stops the trigger.
- Before removing an agent under "Participants" or retiring one on Agents, check which triggers
  would stop.
- In the model input, check that nixie marks the words of an outside event as outside content.
- triggers-page: on `/triggers`, check what each trigger waits for, its next time and whom it wakes.
  Follow the thread link to its conversation. If a trigger can't wake anyone, look for the reason in
  its row. With several triggers, search by note, agent or condition.

## How a user reaches it

- Ask an agent to watch for an event or a time, or to list or stop triggers.
- Open Yap, then Triggers.

## How to drive it

Queue `triggers_set` with `action script-reply --tool-calls`. Supply a `note` and
`"when":{"on":"time.at","match":{"at":"<future ISO 8601 time>"}}`. Send a message and wait for the
trigger on `/triggers`. Queue a reply and move past the time with `action advance-clock --minutes`.
Open the thread, read the reply and turn on transcript records to read the note.

For an event, use the [mail map](feature-mail.md#how-to-drive-it) or the
[texts map](feature-texts.md#how-to-drive-it) to set and fire an event trigger with a stand-in. Wait
for the agent to set the trigger, then queue the reply and deliver the event. Open the trigger's
thread to see the reply. Read `bun verify model input` before another turn takes its place.

Let a `time.repeats` trigger with a note fire once. On Triggers, open the menu beside its note and
choose "Stop trigger". Press Escape and check the trigger remains. Open the menu again, choose "Stop
trigger" and confirm. To stop it through the agent instead, queue `triggers_stop` with the
`triggerID` from `triggers_set` or `triggers_list` and send a message. Wait for the trigger to leave
the list before advancing past the next occurrence. Check that only the earlier note remains in the
transcript.

## Gotchas

- Set the trigger before bringing the event. A match from before the trigger was set does not start
  a turn.
- To open a fresh thread at a time, follow the [chat map](feature-chat.md#how-to-drive-it).
