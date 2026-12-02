# Agent SDK probes

An Agent SDK probe is one query that checks one SDK behaviour nixie relies on. The same probe runs
against a stub model in CI and against the live model by hand, because CI holds no model credential
and the stub is the only model a pull request check can reach.

- Write the probe as a function in the conversation guest's
  [`sdk-contract`](../../../../guests/conversation/src/sdk-contract/index.ts) folder.
- Run the probe against the guest's
  [stub model](../../../../guests/conversation/src/test-utils/start-stub-model.ts) from a
  `*.agent-sdk.test.ts` suite in `guests/conversation/src/`.
- Run it against the live model from a `*.model-api.test.ts` file in
  `guests/conversation/evals/sdk-contract/`, which imports it from
  `@heynixie/conversation/sdk-contract`.

When the stub passes and the live model fails on the same SDK version, the stub differs from the
model. Fix the stub or the probe until both pass, so CI keeps catching what the live model would.
