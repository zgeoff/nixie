# 0057: The distribution is the feature switch

- Date: 2026-11-26
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

The distribution decides which features run: it turns a feature on by wiring it in, and leaves it
out by leaving out its wiring. A feature left out adds no operations, so neither the model nor a
client sees it. The web app's view of a feature's content comes from an optional package. nixie
starts without the features a distribution never wired in.

Put each provider-specific integration that uses nixie's credentials behind an adapter. Declare its
port in the feature that consumes it, even when there is only one provider.

## Why

- You can skip accounts and infrastructure that only the features you left out need.
- Each client lists what a capability reaches, so no list of switches needs to stay in step with the
  server.

## Rejected alternatives

| Option                                                                    | Why not                                                                                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Opt-in switches in the deployment config, reported to clients             | The distribution's wiring already decides which features exist, so a switch list would be a second copy (2026-12). |
| Add an interface only when you plan to support a second provider          | You can give the core a dependency that you can't leave out.                                                       |
| Load plugins from disk at runtime                                         | Plugins can run outside the release's tests and dependency checks.                                                 |
| Keep optional features in the core and give only their providers switches | You still need infrastructure such as a desktop image.                                                             |
