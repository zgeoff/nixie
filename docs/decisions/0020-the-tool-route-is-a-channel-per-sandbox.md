# 0020: A sandbox calls tools over its own channel

- Date: 2026-10-09
- Decided by: the owner
- Status: decided

## Decision

In release builds, each sandbox that calls tools uses a dedicated channel and has no network route
to the host. nixie identifies the sandbox by its channel and accepts calls only with a live
credential for the step or worker run that handles the call.

## Why

- A sandbox cannot call tools as another conversation or task run by naming it in the call.
- The sandbox can call tools while the host's other services stay out of reach.

## Rejected alternatives

| Option                                                     | Why not                                                                           |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Allow the sandbox to reach the host address                | The sandbox also reached the service that manages all sandboxes (tested 2026-10). |
| Allow a single port on the host for a shared tool endpoint | nixie would have to authenticate the sandbox on each call.                        |
| Give the tool endpoint its own host address                | Services that listen on every host address would still be reachable.              |
| Trust the sandbox to name the caller                       | The sandbox can supply another caller's name.                                     |
