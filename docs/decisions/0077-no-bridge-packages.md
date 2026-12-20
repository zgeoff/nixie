# 0077: No bridge packages or shared contract libs between features

- Date: 2026-12-17
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

Features never share a bridge package or a contract lib. Each consumer declares the port it needs,
and the distribution wires a provider to it. The agent layer (`modules/agent`) holds contracts many
features implement for another part to consume. A service is the kernel's one plug-in point for a
part that is core and optional, such as timers or search. The kernel reaches a service only through
its service key, and names no service. The core tier's own mechanisms, such as events, settings and
secrets, take registrations from every feature and name none. A lib holds no state, no registry and
no feature's domain: no `*-schema.ts` file and no module-level mutable state.

Treat copied code as a defect when a layer of glue could provide it and the boundaries still hold.

Find each package and the checks that enforce these rules in the
[code layout](../architecture/code-layout.md). The reasons and the options turned down follow in
this record.

## Why

- A distribution can leave any feature out, because no feature depends on a package that names
  another.
- A shared contract lib becomes a hub that every feature imports, and it gathers the nouns of
  features.

## Rejected alternatives

| Option                                   | Why not                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| bridge packages a distribution chooses   | A bridge names two features, so leaving one out leaves a broken bridge. |
| contract libs of types only, one per hub | The types become a contract that both sides must change in step.        |
