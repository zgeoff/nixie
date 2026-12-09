# coding

The model can start a coding session in another program through the coding gateway. nixie asks
before every start, because the starter rule `ask-coding-sessions` holds each `coding.start`. Once
the user approves, nixie starts one session, binds it to a task of its own, and shows the session's
state on the tasks page as it changes. A stop of the task also stops its session.

## Sub-features

- held-start: the approvals page lists the start under "Routine". The button "Run coding.start"
  approves it.
- session-task: after the approval, a task with the coding task's name waits for the session's
  events.
- sessions-group: `/tasks` shows the region "Coding sessions", with an entry per task that says the
  session runs outside nixie and gives its state and last event. The state moves with no reload.
- stop: "Stop" on the task asks to confirm with "Stop the task", and warns that it also stops the
  coding session. The stop releases the session.
- close: "Close" on a stopped task asks to close it for good.
- held-spawn: on a start with `NIXIE_VERIFY_HOLD_SPAWNS=1`, a rule also asks before `coding.spawn`,
  so after the start's approval the spawn waits behind a card of its own.

## How a user reaches it

- Ask in the conversation for a coding session. The model calls `coding_start`.
- Open "Proposals" and approve the start, then open "Tasks".

## How to drive it

Run `up --restart` with `NIXIE_VERIFY_CODING=1`, which runs the coding gateway as a double. Queue a
reply that starts a coding task, send a message as the [chat map](feature-chat.md) says, and queue
the reply for the turn that the approval starts:

```wringer
bun verify action script-reply --text 'I asked to start the session.' --coding-task '{"name":"Login fix","brief":"Fix the login test.","repo":{"url":"https://example.net/acme/app.git","ref":"main"}}'
bun verify action script-reply --text 'Thanks, I have your answer.'
bun verify proposals --tool coding.start
```

Approve it on the approvals page: expand the entry and press "Run coding.start". Then read the task
and the session it bound. The task's state and last record show that it waits for the session:

```wringer
bun verify task --name 'Login fix'
bun verify db query "select adapter, origin, unbound_at from coding_sessions"
bun verify browser goto /tasks
```

Move the session's state on the gateway, and watch the entry change on the open page:

```wringer
bun verify action set-session-state --state blocked
bun verify browser snapshot --wait-ms 10000 --until-text 'Waiting for you'
```

`--state done` moves it to Idle. Then press "Stop" in "Controls for Login fix" and "Stop the task",
and read `unbound_at` again.

## Gotchas

- The conversation also has a "Stop" button. Click the one inside the group "Controls for <name>",
  by its ref.
- A second coding check since `up` finds the first one's session too. Find yours by its task name.
- The gateway double reads the session's state every second or two, so give a snapshot 10 s.
