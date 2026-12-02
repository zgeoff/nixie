# Run the Agent SDK contract suite

The [Agent SDK contract suite](../architecture/core/sdk-contract-suite.md) is a set of probes. Each
probe runs the Agent SDK version that `bun.lock` pins, sends the model one query, and checks one
behaviour that nixie relies on.

On each pull request that changes the `@anthropic-ai/claude-agent-sdk` version, nixie's own
[`sdk-contract` job](../../.github/workflows/sdk-contract.yml) runs every probe of the
`test:model-api` lane except 2, and posts the result as the `sdk-contract` check. Those 2 tests need
an imp, so a person runs them by hand on the same pull request, as
[Where a by-hand run goes](#where-a-by-hand-run-goes) says. Merge the pull request only after the
check and those two tests pass at its head commit, as the Agent SDK bump rule in
[AGENTS.md](../../AGENTS.md) requires.

## The sdk-contract job

The job runs when a pull request from a branch of this repository opens, reopens or gets a push. It
runs the probes of the `test:model-api` lane only when the diff of the root `package.json` or
`bun.lock` changes a line that names the SDK package. Otherwise the job passes without running the
probes. A pull request from a fork gets no secrets, so the job passes for it without running the
probes, and a person runs the whole lane by hand.

The job runs every `evals/sdk-contract/*.model-api.test.ts` file except the first of these 2 tests
of the lane, which need an imp broker. The second lies outside that folder, so the job never lists
it:

- The `model-grant` probe, in `evals/sdk-contract/model-grant.model-api.test.ts`, drops every
  `ANTHROPIC_*` variable and sends only the grant's placeholder credential. Only an imp broker
  replaces that placeholder, so OpenRouter refuses it.
- The pinned-memory test, in
  `guests/conversation/src/memory-index/run-pinned-change-turns.model-api.test.ts`, names a model by
  an Anthropic ID that OpenRouter does not take.

The job runs Claude Haiku through OpenRouter, on its Anthropic Messages endpoint
`https://openrouter.ai/api`, with the model `anthropic/claude-haiku-5.5@preset/sdk-contract`. The
`sdk-contract` preset in the OpenRouter account limits the model to the `anthropic` provider,
because Claude Code sends no provider setting of its own.

- Add the OpenRouter key as the repository Actions secret `OPENROUTER_API_KEY`, under Settings,
  Secrets and variables, Actions. The job passes it to the suite as `ANTHROPIC_AUTH_TOKEN`.
- Create the `sdk-contract` preset in OpenRouter, with the provider order `anthropic` and no
  fallback to another provider.
- Leave the check out of the required checks and the `main` ruleset. The job runs the suite only on
  an SDK bump, so a required check would block every other pull request.

A failing job names the probes that failed in its log. Act on each as
[Act on a failing probe](#act-on-a-failing-probe) says.

## Where a by-hand run goes

Run the lane by hand inside an [imp](../glossary.md), a sandboxed microVM. The imp's broker removes
the credential from each request to the model API, and adds the real one:

- On an imp that a coding agent works in, the broker adds that agent's Claude subscription login.
- On an imp with a model [grant](../glossary.md), the broker adds the grant's credential.

Each probe starts the Claude Code CLI that the SDK runs, with an empty config directory, and passes
it the credential from `ANTHROPIC_AUTH_TOKEN` or `ANTHROPIC_API_KEY`. Inside an imp, any non-empty
value works, because the broker replaces it.

Outside an imp, the `model-grant` probe and the pinned-memory test fail, so the `sdk-contract` job
leaves them out. The `model-grant` probe drops the credential you set, and sends only a placeholder,
which only a broker replaces. A local Claude Code login never reaches the probes either, because
each probe starts the CLI with an empty config directory.

## Run the suite

`NIXIE_SDK_CONTRACT=1` turns the probes on. Without it every probe skips, so a plain `bun test`
never calls the model. With it and neither credential variable set, every probe fails. Each command
below sets `RIG_ALLOW_WIDE_RUN=1`, because outside CI rig and the test preload refuse to run a whole
lane or folder without it.

1. Check out the pull request's head commit:

   ```bash
   gh pr checkout <pr_number>
   ```

   `<pr_number>` is the number of the Agent SDK bump pull request.

2. Install its dependencies:

   ```bash
   bun install
   ```

3. Run the 2 tests that CI leaves out, with a placeholder credential:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     bun run test:model-api evals/sdk-contract/model-grant.model-api.test.ts \
     guests/conversation/src/memory-index/run-pinned-change-turns.model-api.test.ts
   ```

   To run the whole lane instead, which also covers what the `sdk-contract` job runs, leave out the
   two file names. Every test that you run must pass. The GPT-Live test has its own command,
   `test:gpt-live`. Expect `0 fail`, and no `skip` line. The suite takes about 8 minutes on an
   agent's imp.

4. Post a comment on the pull request. Give the head commit's SHA and the command. Add the summary
   lines of the output, from the `pass` count to the `Ran` line:

   ```bash
   gh pr comment <pr_number> --body-file <comment_file>
   ```

   `<comment_file>` is a file that holds the comment.

After a push to the pull request, run the suite again at the new head. Post a new comment.

## Run the suite on another model

Run the suite on a model outside Claude to find which behaviours that nixie relies on break on that
model. The suite reads the model from `NIXIE_SDK_CONTRACT_MODEL` and the base URL from
`NIXIE_SDK_CONTRACT_BASE_URL`, and sets the CLI's small-model variables to the model. With neither
variable set, it runs Haiku 5.5 on the default endpoint.

1. In an imp, read the model's credential from the `nixie` vault item `openrouter-test`, field
   `credential`, into the sandbox's secret for the model host. Never print it.
2. Run the probes with the model and its pinned provider:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     NIXIE_SDK_CONTRACT_MODEL=<model> NIXIE_SDK_CONTRACT_BASE_URL=<base_url> \
     bun run test:model-api
   ```

   `<model>` is the model ID the aggregator takes, and `<base_url>` is the aggregator's Anthropic
   Messages base URL.

3. Read the output. Each failing probe names a behaviour that can break on that model, which the
   [list of probes](../architecture/core/sdk-contract-suite.md#the-probes) describes.

## Act on a failing probe

A probe that fails on a new SDK version shows that a behaviour nixie relies on changed.

1. Read the failing assertion.
2. Find the code or design that relies on it in the suite's
   [list of probes](../architecture/core/sdk-contract-suite.md#the-probes).
3. If nixie needs the old behaviour, change that code before the bump merges. If nixie no longer
   needs it, rewrite the probe to the new behaviour.
4. Run the suite again. Post the new output on the pull request.

## Act on a probe that stops at its time limit

Bun prints `this test timed out after <limit>ms` for a probe that runs past its limit. The assertion
error printed after that line comes from the stopped probe, so ignore it.

1. In the probe's test file, set the probe's limit to `120_000`, so the probe finishes and you can
   time it. The limit is the last argument of the probe's `test` call, in milliseconds, and 120 s is
   the most that any model API test may take.
2. Run the suite with a JUnit report:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     bun test guests/conversation/evals/sdk-contract \
     --reporter=junit --reporter-outfile=<report_file>
   ```

   `<report_file>` is the path of the XML report. Each `testcase` element's `time` attribute holds
   the probe's time in seconds.

3. Set the probe's limit to about twice its time, in milliseconds, at most `120_000`.
4. Run the suite again, and expect `0 fail`.
