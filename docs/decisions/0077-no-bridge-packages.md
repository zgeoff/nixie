# 0077: No bridge packages or shared contract libs between features

- Date: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

Features never share a bridge package or a contract lib. Each consumer declares the port it needs,
and the distribution wires a provider to it. The agent layer is the one place where contracts that
many features plug into live. A lib holds no state, no registry and no feature's domain: no
`*-schema.ts` file and no module-level mutable state.

Copying code that a layer of glue could provide, while the boundaries hold, is a defect.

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
