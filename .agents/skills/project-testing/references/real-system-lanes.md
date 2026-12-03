# Lanes that need a real system

- Run the `*.imp.test.ts` suites by hand, with the
  [imp isolation runbook](../../../../docs/runbooks/imp-isolation-tests.md). Each needs a real impd,
  the daemon that runs each sandbox in a VM called an [imp](../../../../docs/glossary.md), on a host
  with `/dev/kvm`. The suites skip until the runbook's variables are set. A suite that skips has not
  passed.
- Keep a `*.imp.test.ts` suite for what only a real impd shows, such as an imp that reaches the
  model host through the broker. Test every other case of the imp adapter in the unit tests, on
  `startTestImpd` from `@impz/testing`, which needs no `/dev/kvm`.
- Run the model API tests by hand only inside an imp, with both `NIXIE_SDK_CONTRACT=1` and
  `NIXIE_SDK_CONTRACT_BROKER=1`, as the
  [SDK contract suite runbook](../../../../docs/runbooks/sdk-contract-suite.md) shows. The imp's
  broker supplies the model credential, and the broker flag turns on the 3 tests that the
  `sdk-contract` job skips. Without `NIXIE_SDK_CONTRACT=1`, every test skips and the command passes.
  To gate a new test, read [Agent SDK probes](./agent-sdk-probes.md).
- Give the GPT-Live test `OPENAI_API_KEY` and the headless browser from `bun run test:chromium`.
  Without `NIXIE_GPT_LIVE=1`, its tests skip. The `test:model-api` command never runs it.
