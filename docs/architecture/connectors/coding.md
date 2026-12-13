# Coding tasks

The user asks the assistant to start or join an atc coding session and gets a nixie task to follow
and message. Atc runs the coding agent and keeps its workspace and transcript. The task relays
messages and reports what happens without calling a model of its own. When the task stops, closes or
fails, nixie tries to stop a session it started. If nixie joined the session, it releases the
binding so the session can keep working.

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

Before you edit, trace the affected path between the task and atc. Check what must stay true when
nixie retries a call, an event arrives late or the task stops.

See [task controls and step commits](../core/tasks.md),
[action attempts and reconciliation](../core/actions.md), and
[delivery to task inboxes](../core/triggers.md).

## The session binding

The server connects the coding runner to atc's gateway through the coding adapter using a deployment
credential. Without coding configuration, the server omits the tools, event source and cleanup
sweep, and leaves existing coding tasks unclaimed. See [credentials](credentials.md) and
[feature switches](../platform/feature-switches.md).

The assistant receives a task ID when `coding.start` creates a task. To start a session, supply the
Git repository's HTTPS or SSH address and use a configured target on an atc daemon. Put the context
the coding agent needs in the brief, because atc receives the brief as its prompt. The caller
authorizes atc to trust the requested Git checkout when they start a session. To join, use the
session's short ID. Nixie keeps the brief and refuses overrides for the session's target, agent or
model.

`coding.list_sessions` gives the assistant stable short IDs and shows open bindings for sessions on
configured targets that have yet to end. A listing can be partial when a daemon is down. The tool
returns an error if the gateway call fails or if a configured daemon is unavailable and the gateway
lists no sessions on configured targets. Nixie checks the session again at join time because the
listing can go stale. Nixie refuses an unknown ID or a session that has ended, gone out of reach or
moved outside the configured targets.

For a new session, nixie creates the task and queues the spawn in the same transaction, so the user
can have a task before atc has a session. The assistant sees `starting` in `task.list` and
`coding.read` until the session starts. If a rule holds the start or the spawn, the assistant sees
`awaiting_approval` and the short proposal ID. If the user must approve `coding.start`, nixie waits
for approval before creating the task. If the user must approve the spawn, the assistant has the
task ID.

Nixie tells the assistant when the session starts or when the user needs to confirm whether it
started. If the spawn fails, nixie ends the task and reports the failure to the assistant as soon as
the queue settles it.

Check for an open binding inside both transactions that can bind a session, when nixie creates a
joined task and when it commits the binding after a spawn. A check before either write can miss a
concurrent join. If a joining task still holds the open binding, nixie reports the conflict when it
processes the spawn result and leaves the session with that task.

A start names its repository's host as the destination of the call, and a join names its session as
`<adapter ID>:<session ID>`. Under the starter rules, a start on a host that the places directory
marks as known or the user's own applies at once. A start on any other host, and a join, asks. nixie
spawns the session through the queue under the same rules. A rule that asks about `coding.start`
holds it for the user's approval. See [rules](../policy/rules.md) and
[approvals](../policy/approvals.md).

## Messages and steers

The user sends a message to the task through the ordinary conversation API, using the task as the
thread. When the task has a binding, the runner sends the message as a note so the user can ask a
question without interrupting the coding agent's work. If the runner processes the message before
the task has a binding, the runner reports that the session missed the message. The assistant can
send a note with `coding.message` or change the work with `coding.steer`. The adapter checks the
session's state before sending terminal input and refuses the steer if the session is waiting.

Both tools queue work on the coding task and use the bound session as the destination for the policy
check on the send. Inside the queue transaction, check the calling step's lease, the destination
task and its binding so a stale turn or a concurrent stop cannot add input after cancellation.

Match answers to the message reference from the note's delivery outcome. The runner can hold an
answer that arrives before the note's delivery outcome so the answer can still reach the sender.
Send replies to the user's messages through the report target.

After an ambiguous call, the queue can repeat a spawn or note under the original key within its
replay window. Settle an ambiguous steer with the user, because atc takes terminal input without a
key and typing it again could submit it twice.

## Session events

Without a saved cursor, the event source starts at the latest cursor. It routes events to bound
tasks and commits its shared cursor with the task inputs it delivers. Before recording the session's
end, nixie can catch up from the binding's cursor. Across retries with the same spawn key, preserve
the cursor saved before the first attempt, including after a restart. A newer cursor could skip the
session's first events. Keep the trail event's identity across both reads so the same event lands
once. When you drop an event for a stopped or finished task, leave its key available for a task that
later joins the session. The adapter polls bound sessions whose end it has yet to see, even when the
trail is quiet.

Use `coding.watch` to replace the wake set that nixie uses to select events for the inbox. Other
delivered events stay on the task's thread and can update the recorded session state. The event
source requests a step for an answer or session end even with an empty wake set. When a session
ends, the runner reports the last reply or a summary if the reply is unavailable. Watch `ended` to
wake on that report. Otherwise the report waits for the next turn. The runner can finish the task
even after forgetting erases the end event's text, because the event retains the state. Losing
reachability can wake a task without finishing it. Nixie ends the task when the gateway confirms the
session no longer exists. A suspended session stays open.

Use `coding.read` for the current state from atc, because the task list shows the last state
recorded in the binding. Before the session starts, the assistant can check the start status. During
the session, the assistant can read the latest reply and request the prompt or the end of the
transcript. Live reads require an unfinished coding task.

To catch up on notes without changing which events wake the conversation, call `coding.read` with
`{ task, notes: {} }`. The assistant gets the notes nixie recorded for that task, newest first,
including notes outside the wake set. Pass the returned `next` value as `notes.before` to keep
reading. Each page holds up to 20 notes and 8,000 characters of note text. A long note can span
pages.

Nixie reads notes from the task's own records, even after the session ends or when atc is offline.
Ask for the prompt or transcript in a separate call. Treat session text as outside content in reads,
forwarded events and reports.

## Releasing a session

When you pause a coding task, the session can keep working in atc. When a task that joined a session
stops, closes or fails, nixie releases the binding and leaves the session running. For a session the
task started, nixie commits the release with a policy-checked stop action when the task stops. Keep
the action eligible after the task stops or closes so nixie can still stop the session. If the
outcome is ambiguous, the connector checks the session's state in atc. On close or failure, nixie
calls the adapter directly for a session the task started and still binds, and keeps the binding if
the stop fails and the session isn't known to be missing.

The cleanup sweep retries unfinished releases at startup and periodically. After a task ends, the
sweep can recover an unread successful spawn outcome. That lets nixie clean up the session even if
the task stopped while atc was starting it. If forgetting removed the outcome before nixie could
bind the session, the sweep records the loss and tries to notify the report target. The session can
still be running in atc.
