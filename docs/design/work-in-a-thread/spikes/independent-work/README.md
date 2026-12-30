# Spike: Can one agent do independent work without sharing permissions?

A scheduled check can wait while the same agent handles a new question. We also tested when a second
agent can use a permanent permission you granted to the first.

## Question

Can we reuse the thread runner for each assignment and the existing rule matcher for each agent?

## Answer

- Four Friday cases kept a check separate from a chat and a review across restarts.
- Ten calendar cases compared identities, including rules written before the reviewer existed.
- With one actor per agent, a rule for one actor and one task still required both.
- With a shared actor, adding the agent to the task's list of subjects matched either.
- A separate actor also missed old restrictions. Nine delegated reads tested how to combine both
  callers' decisions.

Reuse the runner. Give each distinct agent its own actor only with a migration for existing
restrictions.

## Run it

Follow the [setup instructions](results.md#setup) in a disposable checkout at the tested revision.
Set `patch` to the absolute path of [the experiment](proof.patch) from the design branch.

```sh
git apply --check "$patch"
git apply "$patch"
bun run test modules/threads/src/threads.test.ts modules/rules/src/test-utils/start-desk-host.test.ts
```

## Results

Read [the outcomes, controls and limits](results.md).

## Untested

The two experiments use separate hosts. See [what remains untested](results.md#untested) before
drawing conclusions about the product.
