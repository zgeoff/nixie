# 0057: Every optional feature has a switch

- Date: 2026-11-26
- Decided by: Not recorded
- Status: decided

## Decision

Use the deployment config to turn optional features on or off, with opt-in as the default. Keep the
core able to start and read the records it needs with those features off. Put services nixie reaches
with its own credentials behind adapters. Define the interface in the module that needs the service,
even when there is only one provider.

## Why

- You can run nixie without the accounts or infrastructure that an optional feature needs.
- The server and client use the same feature settings.
- After you turn off a feature, nixie can still track what happened to interrupted work.

## Rejected alternatives

| Option                                                                    | Why not                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Add an interface only when you plan to support a second provider          | You can end up with a core dependency that you can't turn off.         |
| Define the switch separately in each feature                              | You have to keep the server and client rules in sync for each feature. |
| Load plugins from disk at runtime                                         | Plugins can run outside the release's tests and dependency checks.     |
| Keep optional features in the core and give only their providers switches | You still need infrastructure such as a desktop image.                 |
