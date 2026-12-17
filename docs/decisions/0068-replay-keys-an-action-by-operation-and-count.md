# 0068: Replay keys an action by operation and count; a mismatch is a fault

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

Inside a typed client's script, the kernel keys each action by the tool use, the operation and its
count: the nth use of that operation in the tool use. When the script runs again after a crash, a
key that committed returns the original result of a completed read and the current state of a
pending action. A key that never committed runs. The same key with different input returns
`diverged`, and the script stops. When a read the script needs was erased, replay stops the script
and says why, and never repeats the read.

Each fresh invocation creates a distinct action, even with identical arguments, in one script or in
one turn. nixie never infers intent from matching arguments. Replaying a committed action never
queues a second send. nixie tells the acting thread what ran, what is pending and what is unknown,
so the assistant can decide whether to ask again.

## Why

- A rerun continues the original execution. With fresh data, the script could take another branch
  after you answer a question.
- You can mean to send the same thing twice, such as a test email.
- Reading again after a forget would either change the script's path or keep what you forgot.

## Rejected alternatives

| Option                                                  | Why not                                                                                                          |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| keys by position in the script                          | When the script takes another branch, a different operation can land on a recorded position and take its result. |
| reusing the recorded result when the input changed      | The script would act on a result for input it no longer passes.                                                  |
| treating repeated sends with identical arguments as one | Identical arguments don't show identical intent, so nixie would drop a send you asked for.                       |
