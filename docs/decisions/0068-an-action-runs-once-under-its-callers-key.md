# 0068: An action runs once under its caller's key

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided

## Decision

A caller that can make the same call again after a crash, such as a typed client's script, passes a
key with each action. In a script, the key is the tool use, the operation and its count: the nth use
of that operation in the tool use. A repeat of a key that committed returns the first action's
result, or its current state while it is pending. A repeat that comes while the first action still
runs in the same process waits for it. A repeat from inside the first action's own run fails at
once, because waiting for the first action would never end. When a crash cut the first action, the
repeat says the call was interrupted and leaves the check to the caller. A key that never committed
runs. When the first action's result was forgotten or never kept, such as a secret, the repeat fails
and says why, and never runs the action again.

A script that goes on after a wait or a crash looks up what each call did by its key, and nothing
compares the input again. The call gets the first action's result, even when the script now passes
other input.

Each fresh invocation creates a distinct action, even with identical arguments, in one script or in
one turn. nixie never infers intent from matching arguments. Replaying a committed action never
queues a second send. nixie tells the acting thread what ran, what is pending and what is unknown,
so the assistant can decide whether to ask again.

## Why

- A rerun continues the original execution. With fresh data, the script could take another branch
  after you answer a question.
- You can mean to send the same thing twice, such as a test email.
- Repeating a call after you forget the action could run it twice. Forgetting an item the action
  read leaves the action's own result available for replay until it expires.

## Rejected alternatives

| Option                                                  | Why not                                                                                                          |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| keys by position in the script                          | When the script takes another branch, a different operation can land on a recorded position and take its result. |
| stopping the script when a call's input changed         | The action already ran, so its recorded result is what happened, whatever the script passes now.                 |
| treating repeated sends with identical arguments as one | Identical arguments don't show identical intent, so nixie would drop a send you asked for.                       |
