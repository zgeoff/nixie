# 0069: Operations are the only API

- Date: 2026-12-17
- Updated: 2026-12-23
- Decided by: the user
- Status: decided
- Not built yet: the typed client, in [Scripts](../design/core/scripts.md)

## Decision

A feature declares each operation once: its description, input and output schemas, refusal, impact,
effects, `describe` and its steps. Everything that exposes operations reads them: the regular tools,
the typed client, and your web app and CLI over one generic wire of `act`, `find`, `list` and
`follow`. The web app's types are generated from the distribution's operations.

Every operation declares `describe`, which tells you about one action, apart from the operation's
description. The guidance on when and how the model uses an operation lives on the operation, so the
regular tools and the typed client both draw on it.

Three things a browser does go beside the operations, and none of them can act:

- A live connection, such as a view of the computer, opens by running an operation, so the rules and
  the record cover it. After that it carries only bytes.
- A page shown in a frame has a route of its own.
- A sign-in proof or code goes straight to the service that checks it, devices or secrets.

## Why

- Adding an operation changes no code in the tools, the typed client or the API, and adding a new
  way to reach operations changes no feature code.
- A contract generated from the operations can't drift from what the server runs.
- An optional `describe` would let an author skip the account of the action you see.

## Rejected alternatives

| Option                                                                  | Why not                                                                                        |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| a public contract kept by hand                                          | It drifts from the operations, and each feature change edits two places.                       |
| API procedures and tool specs for each feature                          | Each way to reach an operation copies it, and a feature left out still leaves code in the API. |
| defaulting `describe` to the description when an operation has no input | An author could skip the account of the action.                                                |
