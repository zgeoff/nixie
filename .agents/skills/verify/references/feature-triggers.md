# triggers

Set a trigger in the thread where an agent should hear the news. A matching event wakes that agent
in that thread. Use the [reminders map](feature-reminders.md) for a note at a time.

## Sub-features

- match: set a trigger with `triggers_set`, with the event and the fields it must match.
- list: get the trigger's ID and state from `triggers_list`.
- stop: use `triggers_stop` to end future deliveries.
- recipient: in a thread with two agents, only the one that set the trigger receives the news. Check
  its model input for words marked as outside content.
- quiet conversation: `conversation.quiet` wakes every agent in the thread, and the thread shows one
  notice. When you remove the agent that set it, the trigger passes to an agent that stays.

## How a user reaches it

- Ask the agent in the thread to watch for an event, or to list or stop its triggers.

## How to drive it

Use the [mail map](feature-mail.md#how-to-drive-it) or the
[texts map](feature-texts.md#how-to-drive-it) to set and fire an event trigger with a stand-in. Wait
for the agent to set the trigger, then queue the reply and deliver the event. Open the trigger's
thread to see the reply. Read `bun verify model input` before another turn takes its place.

To stop delivery, queue `triggers_stop` in `action script-reply --tool-calls` with the `triggerID`
the agent received from `triggers_set` or `triggers_list`. Send a message to drive the call, then
bring another matching event after the call finishes.

## Gotchas

- Set the trigger before bringing the event. A match from before the trigger was set does not start
  a turn.
- To open a fresh thread at a time, follow the [chat map](feature-chat.md#how-to-drive-it).
