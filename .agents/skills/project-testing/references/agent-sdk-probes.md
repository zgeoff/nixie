# Agent SDK probes

An Agent SDK probe is a query, or a few, that checks one SDK behaviour nixie relies on. Most probes
run against a stub model on every pull request, because the stub is the only model that every pull
request's checks can reach. On an Agent SDK bump, the `sdk-contract` job runs every probe against
the live model except the 3 tests, in 2 files, that need an imp broker, and a by-hand run in an imp
runs all of them.

- Write the probe as a function in the conversation guest's
  [`sdk-contract`](../../../../guests/conversation/src/sdk-contract/index.ts) folder.
- Run the probe against the guest's
  [stub model](../../../../guests/conversation/src/test-utils/start-stub-model.ts) from a
  `*.agent-sdk.test.ts` suite in `guests/conversation/src/`.
- Run it against the live model from a `*.model-api.test.ts` file in
  `guests/conversation/evals/sdk-contract/`, which imports it from
  `@heynixie/conversation/sdk-contract`.
- Gate a model API test with `test.skipIf` on `isBrokerRunEnabled` from the same package when it
  passes only behind an imp broker, such as a test that sends the broker's placeholder credential or
  names a model by its Anthropic ID. Gate every other one on `isContractRunEnabled`. The
  `sdk-contract` job runs the lane through OpenRouter with no broker, so a test on the wrong gate
  fails there.

When the stub passes and the live model fails on the same SDK version, the stub differs from the
model. Fix the stub or the probe until both pass, so CI keeps catching what the live model would.
