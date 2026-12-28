# 0020: A sandbox calls tools over its own channel

- Date: 2026-10-09
- Decided by: the user
- Status: decided
- Applies when a sandbox calls a tool directly. [Scripts](../architecture/assistant/scripts.md)
  return their calls to the host instead.

## Decision

In release builds, give each sandbox that calls tools its own channel to its tool endpoint. nixie
identifies the sandbox by its channel and accepts calls only with a live bearer token for that
endpoint.

See
[how sandboxes reach the tool endpoint](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/connectors/sandboxes.md#the-tool-route).

## Why

- A sandbox cannot impersonate another conversation or task run by naming it in a tool call.
- A sandbox can call tools with network access to other host services blocked.

## Rejected alternatives

| Option                                                     | Why not                                                                                          |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Allow the sandbox to reach the host address                | In the October 2026 test, the sandbox reached the imp daemon through the allowed bridge address. |
| Allow a single port on the host for a shared tool endpoint | imp would need rules that allow access by port.                                                  |
| Give the tool endpoint its own host address                | The sandbox could still reach services that listen on every host address.                        |
| Trust the sandbox to name the caller                       | The sandbox can supply another caller's name.                                                    |
