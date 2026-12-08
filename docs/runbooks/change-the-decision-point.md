# Change the decision point

Follow these steps when a change adds a tool, an effect or a starter rule, or changes the stages of
the [decision point](../architecture/policy/decision-point.md). Keep the scripted scenarios passing
after every such change. They send fixed calls through the stages with the shipped starter rules,
and a scenario fails on any outcome, stage or cause it does not expect. The scenarios that approve
through the real answer path are tests in `modules/api/src/proposal`, so rerun the ones your change
touches there too. Run them from the repo root:

```bash
bun run test modules/policy/src/test-utils/read-scenario-runner.test.ts
```

Expect: every scenario passes.

## Add a tool

1. Write the tool's effect declaration, as
   [a tool definition](../architecture/connectors/tool-calls.md#a-tool-definition) describes. Stage
   1 denies a call whose tool has no declaration, or that has no effect once the effects its prepare
   step adds are counted.
2. Run the scripted scenarios.

## Add an effect

1. Add the effect to the list of effects in the `utils` folder of `modules/policy`, with a comment
   that says what a tool that declares it does.
2. Decide whether the effect always asks. If it does, add it to the always-ask set in the `effect`
   folder.
3. Decide whether a tool that declares the effect runs queued. If it does, add it to the queued
   effects in the `utils` folder, and set each such tool's definition to run queued: registration
   refuses a tool whose mode and effects disagree, unless the tool runs queued and has a prepare
   step.
4. Decide whether a place at `act` may allow the effect. If none may, add it to the effects that no
   place allows, in the `place` folder.
5. Write each [starter rule](../architecture/policy/rules.md#the-starter-rules) that must match the
   effect.
6. Run the scripted scenarios.

## Add or change a starter rule

1. Follow [Rules](../architecture/policy/rules.md) for the rule's format, its evaluation and the
   widening check.
2. Run the scripted scenarios.

## Change the stages

1. Keep every stage that denies or asks on a match before any stage that can allow, and keep one
   decision per call.
2. Update the stage table in [the stages](../architecture/policy/decision-point.md#the-stages).
3. Run the scripted scenarios.
