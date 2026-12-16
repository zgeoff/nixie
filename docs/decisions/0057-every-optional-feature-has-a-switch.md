# 0057: Opt-in switches for server features

- Date: 2026-11-26
- Decided by: the user
- Status: decided

## Decision

Use the deployment config to opt in to features the server reports to clients. Make sure the core
can start and read the records it needs while those features are off. Put provider-specific server
integrations that use nixie's credentials behind adapters. Define the interface in the module that
needs the service, even when there is only one provider.

See
[how feature switches affect startup and clients](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/platform/feature-switches.md).

## Why

- You can skip accounts and infrastructure that only disabled features need.
- The web client reads the server's report of which features are on.
- When nixie restarts after you turn off a feature, it still records interrupted action attempts.

## Rejected alternatives

| Option                                                                    | Why not                                                                |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Add an interface only when you plan to support a second provider          | You can give the core a dependency that you can't turn off.            |
| Define the switch separately in each feature                              | You have to keep the server and client rules in sync for each feature. |
| Load plugins from disk at runtime                                         | Plugins can run outside the release's tests and dependency checks.     |
| Keep optional features in the core and give only their providers switches | You still need infrastructure such as a desktop image.                 |
