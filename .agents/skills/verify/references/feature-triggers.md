# triggers

A trigger belongs to a thread. A matching event or time wakes every agent there, or the one agent
the trigger names. A trigger with a note posts the note in the thread when it fires. The user sees
and stops triggers on the Triggers page.

## Sub-features

- match: set a trigger with `triggers_set`, with the event and the fields it must match.
- platform issues: a trigger on `health.issue` wakes its thread when an issue starts and clears, as
  the [health map](feature-health.md#how-to-drive-it) says.
- list: get the trigger's ID and state from `triggers_list`.
- stop: use `triggers_stop` to end future deliveries.
- To see a trigger's note and who set it, open "Options" in its thread and tick "Show transcript
  records". nixie sends no phone notification.
- recipient: with no `agentID`, every agent in the thread receives the news, one that joined later
  too. With `agentID`, only that agent does, and removing it stops the trigger. Before you confirm a
  removal in the thread's "Options", or a retirement on the Agents page, read the triggers it would
  stop. Read the words of an outside event in the model input, and check that they are marked as
  outside content.
- triggers-page: `/triggers` shows each trigger with its note, its thread, whom it wakes, what it
  waits for, its next time and whether it can fire. "Stop" ends it at the first press. With none,
  the page says "No trigger is set."

## How a user reaches it

- Ask an agent to watch for an event or a time, or to list or stop triggers.
- Open "Triggers" in the main navigation.

## How to drive it

Queue `triggers_set` with `action script-reply --tool-calls`. Supply a `note` and
`"when":{"on":"time.at","match":{"at":"<future ISO 8601 time>"}}`. Send a message and wait for the
trigger on `/triggers`. Queue a reply and move past the time with `action advance-clock --minutes`.
Open the thread, read the reply and turn on transcript records to read the note.

For an event, use the [mail map](feature-mail.md#how-to-drive-it) or the
[texts map](feature-texts.md#how-to-drive-it) to set and fire an event trigger with a stand-in. Wait
for the agent to set the trigger, then queue the reply and deliver the event. Open the trigger's
thread to see the reply. Read `bun verify model input` before another turn takes its place.

To check "Stop", let a `time.repeats` trigger with a note fire once. Press "Stop" on the Triggers
page, or queue `triggers_stop` with the `triggerID` from `triggers_set` or `triggers_list` and send
a message. Wait for the trigger to leave the list before advancing past the next occurrence. Check
that only the earlier note remains in the transcript.

## Gotchas

- Set the trigger before bringing the event. A match from before the trigger was set does not start
  a turn.
- To open a fresh thread at a time, follow the [chat map](feature-chat.md#how-to-drive-it).
