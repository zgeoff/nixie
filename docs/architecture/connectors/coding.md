# Coding tasks

Read this before changing how nixie starts, joins, messages, follows or releases an atc coding
session. The user asks the assistant to start or join a session and gets a nixie task to follow and
message. Atc runs the coding agent and keeps its workspace and transcript. The task relays messages
and reports what happens without calling a model of its own. When the task stops, closes or fails,
nixie tries to stop a session it started and releases a session it joined so it can keep working.

```mermaid
flowchart LR
    User[The user] -->|asks to start or join| Assistant[The assistant]
    Assistant -->|starts| Task[Coding task]
    User -->|messages| Task
    Task -->|queues session actions| Queue[Action queue]
    Queue -->|calls through the coding adapter| ATC[atc session]
    ATC -->|events and state reads| Source[Coding event source]
    Source -->|task inputs| Task
    Task -->|replies and reports| Assistant
```

A binding records which atc session a task supervises and whether nixie started or joined it. The
report target is the task that started the coding task, such as the conversation.

Before you edit, trace the affected path between the task and atc. Check the rules below for what
must stay true when a call is retried, an event arrives late or the task stops.

[Tasks](../core/tasks.md) covers task controls and step commits. [Actions](../core/actions.md)
covers attempts and reconciliation. [Triggers](../core/triggers.md) covers delivery to task inboxes.

## The session binding

The server connects the coding runner to atc's gateway through the coding adapter using a deployment
credential. Without coding configuration, the server omits the tools, event source and cleanup
sweep, and leaves existing coding tasks unclaimed. See [credentials](credentials.md) and
[feature switches](../platform/feature-switches.md).

`coding.start` returns a task ID. A new session needs a Git repository at an HTTPS or SSH address
and runs on a configured target, which names where on an atc daemon it runs. Put the context the
coding agent needs in the brief, because the brief is the prompt atc receives. The start authorizes
atc to trust the requested Git checkout. A join uses the session's short ID, keeps the brief in
nixie and refuses overrides for the session's target, agent or model.

`coding.list_sessions` gives the assistant stable short IDs and shows open bindings for sessions on
configured targets that have yet to end. A listing can be partial when a daemon is down. The tool
returns an error if the gateway call fails or if a configured daemon is unavailable and the gateway
lists no sessions on configured targets. A join checks the session again since the listing can go
stale. It refuses an unknown ID or a session that has ended, gone out of reach or moved outside the
configured targets.

For a new session, task creation commits with the queued spawn, so the user can have a task before
atc has a session. A failed spawn ends the task with a report once the queue settles the failure.
Nixie checks for an open binding in the transaction that creates a joined task and when the spawn
step commits its binding. If a joining task still holds the open binding, the spawn step reports the
conflict and leaves the session with that task. Preserve the checks in both transactions. A check
made before either write can miss a concurrent join.

The starter rules ask for approval of a start or join even when the user asked for it in the current
turn. The spawn still meets policy as a queued action, which the starter rules allow. See
[rules](../policy/rules.md) and [approvals](../policy/approvals.md).

## Messages and steers

The user sends a message to the task through the ordinary conversation API, using the task as the
thread. The runner sends its text as a note when it has a binding, so a question leaves the coding
agent's work in place. If the runner processes the message before it has a binding, it reports that
the session missed the message. The assistant can send a note with `coding.message` or change the
work with `coding.steer`. The adapter checks the session's state before sending terminal input and
refuses the steer if the session is waiting.

Both tools queue work on the coding task, and the queued send meets policy with the bound session as
its destination. Keep the calling step's lease check and the destination task and binding checks
inside the queue transaction so a stale turn or a concurrent stop cannot add input after
cancellation.

Match answers to the message reference from the note's delivery outcome. The runner can hold an
early answer while a note outcome is pending, so an answer racing delivery can still reach the
sender. A reply to the user's message goes through the report target.

After an ambiguous call, the queue can repeat a spawn or note under the original key within its
replay window. Settle an ambiguous steer with the user, because atc takes terminal input without a
key and typing it again could submit it twice.

## Session events

Without a saved cursor, the event source starts at the latest cursor. It routes events to bound
tasks and commits its shared cursor with the task inputs it delivers. Before nixie records the
session's end, it can catch up from the binding's cursor. Preserve the cursor saved before the first
spawn attempt across retries under that key, including after a restart. A newer cursor could skip
the session's first events. Keep the trail event's identity across both reads so the same event
lands once. When delivery drops an event for a stopped or finished task, it leaves the event's key
free for a task that later joins the session. The adapter polls bound sessions it has yet to see
end, even when the trail is quiet.

`coding.watch` replaces the wake set, which helps decide which events enter the inbox. Other
delivered events stay on the task's thread and can update the recorded session state. An answer or
end requests a step even with an empty set. An end outside the set skips the separate progress
message. The runner can finish the task after forgetting erases the end event's text, because the
event retains the state. When a session ends, the runner reports the last reply or a summary if the
reply is unavailable. Losing reachability can wake a task without finishing it.

The task list shows the last state recorded in the binding, so use `coding.read` for a fresh read
from atc. It bounds the last reply and can fetch the prompt or transcript tail on request. Treat
session text as outside content in reads, forwarded events and reports. The tools that take a task
ID refuse tasks from another runner, finished tasks and tasks without an unreleased binding.

## Releasing a session

Pausing holds nixie's task while the session can keep working in atc. When a task that joined a
session stops, closes or fails, nixie releases the binding and leaves the session running. For a
session the task started, a stop commits the release with a policy-checked stop action. Keep that
action eligible after the task stops or closes, or the session can outlive the control meant to stop
it. If the outcome is ambiguous, the connector checks the session's state in atc. On close or
failure, nixie calls the adapter directly for a session the task started and still binds, and keeps
the binding if the stop fails and the session isn't known to be missing.

The cleanup sweep retries unfinished releases at startup and periodically. It can recover an unread
successful spawn after its task ends, so a stop racing a spawn can still clean up the session. If
forgetting removed the outcome before nixie could bind the session, the sweep records the loss and
tries to tell the report target. The session can still be running in atc.
