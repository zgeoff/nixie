# Run the Agent SDK contract suite

The [Agent SDK contract suite](../architecture/core/sdk-contract-suite.md) is a set of probes. Each
probe runs the Agent SDK version that `bun.lock` pins, sends the model a query or a few, and checks
one behaviour that nixie relies on.

On each pull request that changes the `@anthropic-ai/claude-agent-sdk` version, nixie's own
[`sdk-contract` job](../../.github/workflows/sdk-contract.yml) runs the `test:model-api` lane and
posts the result as the `sdk-contract` check. The 5 tests in the 3 files that need an imp broker
skip there, so run the whole lane by hand in an imp on the same pull request, as
[Run the suite by hand](#run-the-suite-by-hand) says. Merge the pull request only after both runs
pass, as the Agent SDK bump rule in [AGENTS.md](../../AGENTS.md) requires. Read the check of the
latest push: its job tests GitHub's merge of the pull request into its base. The by-hand run tests
the pull request's head commit.

## The sdk-contract job

The job runs when a pull request opens, reopens, gets a push or is edited, so that a move to another
base branch tests the new merge. Each title or body edit runs the job again too. It runs the lane
only when the diff of the root `package.json` or `bun.lock` changes a line that names the SDK
package. Otherwise the job passes without running the lane. On an SDK bump from a branch of this
repository, the job fails when the `OPENROUTER_API_KEY` secret is missing, because without a
credential every test of the lane skips. It also fails when the lane passes with no test run, such
as with an empty secret.

A pull request from a fork gets no secrets, so the job never runs the lane for it. On a fork's SDK
bump, the job still passes, but it prints a warning on the check and in the job summary. Treat that
pass as no result: only the by-hand run counts. Run the whole lane by hand, as
[Run the suite by hand](#run-the-suite-by-hand) says, and read the fork's diff first, as that
section asks.

The job leaves `NIXIE_SDK_CONTRACT_BROKER` unset, so the 5 tests in these 3 files skip:

- The 2 tests of the `model-grant` probe, one per header, drop every `ANTHROPIC_*` variable and send
  only the grant's placeholder credential. OpenRouter refuses that placeholder, which only an imp
  broker replaces.
- The pinned-memory test in `guests/conversation/src/memory-index/` names its model by an Anthropic
  ID, which OpenRouter does not take.
- 2 tests of the `tool-output` probe send a result that only an exact count puts past the CLI's
  token limit. The CLI counts with the API's `count_tokens` endpoint, which OpenRouter lacks, and
  without it guesses 4 characters a token, so neither result reaches the limit.

The job runs Claude Haiku through OpenRouter, on its Anthropic Messages endpoint
`https://openrouter.ai/api`, with the model `anthropic/claude-haiku-5.5@preset/sdk-contract`.
OpenRouter's [presets](https://openrouter.ai/docs/guides/features/presets) page documents the
`<model>@preset/<slug>` form of the model field. Its
[Claude Code guide](https://openrouter.ai/docs/guides/guides/claude-code-integration) passes a
preset in a Claude Code model variable against that endpoint, and warns that Claude Code works only
on the Anthropic provider. The preset pins the model to that provider, because Claude Code sends no
provider setting of its own.

Set up the job once:

1. Add the OpenRouter key as the repository Actions secret `OPENROUTER_API_KEY`, under Settings,
   Secrets and variables, Actions. The job passes it to the lane as `ANTHROPIC_AUTH_TOKEN`.
2. In the OpenRouter account that owns the key, create a preset with the slug `sdk-contract`, as the
   presets page says.
3. In the preset's provider routing, set the provider order to `anthropic` and turn fallbacks off. A
   provider order alone still lets OpenRouter fall back to another provider.
4. Leave the check out of the required checks and the `main` ruleset.

OpenRouter's docs say only that a request that names a deleted preset fails, and give no error for a
slug that never existed. When every probe in a job fails at its first model call, check that the
`sdk-contract` preset exists before you read the probes.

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

Set `NIXIE_SDK_CONTRACT_BROKER=1` only inside an imp. It turns on the 5 tests that the
[sdk-contract job](#the-sdk-contract-job) skips, which fail without a broker. The `model-grant`
probe drops the credential you set, and sends only a placeholder, which only a broker replaces. A
local Claude Code login never reaches the probes either, because each probe starts the CLI with an
empty config directory.

## Run the suite by hand

`NIXIE_SDK_CONTRACT=1` turns the probes on. Without it every probe skips, so a plain `bun test`
never calls the model. With it and neither credential variable set, every probe skips too, so a run
that ends with every test skipped proves nothing. Each command below sets `RIG_ALLOW_WIDE_RUN=1`,
because outside CI rig and the test preload refuse to run a whole lane or folder without it.

For a fork's pull request, do these before step 1, because its code runs with the imp's model
credential:

- Read the fork's whole diff for code that runs: package scripts, lifecycle hooks, test files, the
  code they import, and workflow files. Stop if you find code you can't explain.
- Create a new imp for this run only, and destroy it after you post the comment.

1. Check out the pull request's head commit:

   ```bash
   gh pr checkout <pr_number>
   ```

   `<pr_number>` is the number of the Agent SDK bump pull request.

2. Install its dependencies:

   ```bash
   bun install
   ```

3. Run the whole `test:model-api` lane, the 5 broker tests included, with a placeholder credential:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     NIXIE_SDK_CONTRACT_BROKER=1 bun run test:model-api
   ```

   Every test must pass. Expect `0 fail`, and no `skip` line. The lane takes about 8 minutes on an
   agent's imp. The GPT-Live test has its own command, `test:gpt-live`.

4. Post a comment on the pull request. Give the head commit's SHA and the command. Add the summary
   lines of the output, from the `pass` count to the `Ran` line:

   ```bash
   gh pr comment <pr_number> --body-file <comment_file>
   ```

   `<comment_file>` is a file that holds the comment.

After a push to the pull request, run the lane again at the new head. Post a new comment.

## Run the suite on another model

Run the suite on a model outside Claude to find which behaviours that nixie relies on break on that
model. The suite reads the model from `NIXIE_SDK_CONTRACT_MODEL` and the base URL from
`NIXIE_SDK_CONTRACT_BASE_URL`, and sets the CLI's small-model variables to the model. With neither
variable set, it runs Haiku 5.5 on the default endpoint.

1. In an imp, read the model's credential from the `nixie` vault item `openrouter-test`, field
   `credential`, into the sandbox's secret for the model host. Never print it.
2. Run the `test:model-api` lane on the model, except the 5 broker tests:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     NIXIE_SDK_CONTRACT_MODEL=<model> NIXIE_SDK_CONTRACT_BASE_URL=<base_url> \
     bun run test:model-api
   ```

   `<model>` is the model ID the aggregator takes, and `<base_url>` is the aggregator's Anthropic
   Messages base URL. Leave `NIXIE_SDK_CONTRACT_BROKER` unset, so the 5 broker tests skip. They fail
   on an aggregator for the reasons [the sdk-contract job](#the-sdk-contract-job) lists.

3. Read the output. Each failing probe names a behaviour that can break on that model, which the
   [list of probes](../architecture/core/sdk-contract-suite.md#the-probes) describes.

## Act on a failing probe

A probe that fails on a new SDK version shows that a behaviour nixie relies on changed.

1. Read the failing assertion.
2. Find the code or design that relies on it in the suite's
   [list of probes](../architecture/core/sdk-contract-suite.md#the-probes).
3. If nixie needs the old behaviour, change that code before the bump merges. If nixie no longer
   needs it, rewrite the probe to the new behaviour.
4. Run the lane again, as [Run the suite by hand](#run-the-suite-by-hand) says. Post the new output
   on the pull request.

## Act on a probe that stops at its time limit

Bun prints `this test timed out after <limit>ms` for a probe that runs past its limit. The assertion
error printed after that line comes from the stopped probe, so ignore it.

1. In the probe's test file, set the probe's limit to `120_000`, so the probe finishes and you can
   time it. The limit is the last argument of the probe's `test` call, in milliseconds, and 120 s is
   the most that any model API test may take.
2. In an imp, run every probe in the probes' folder, `model-grant` included, with a JUnit report:

   ```bash
   RIG_ALLOW_WIDE_RUN=1 ANTHROPIC_AUTH_TOKEN=imp-broker-placeholder NIXIE_SDK_CONTRACT=1 \
     NIXIE_SDK_CONTRACT_BROKER=1 bun test guests/conversation/evals/sdk-contract \
     --reporter=junit --reporter-outfile=<report_file>
   ```

   `<report_file>` is the path of the XML report. Each `testcase` element's `time` attribute holds
   the probe's time in seconds.

3. Set the probe's limit to about twice its time, in milliseconds, at most `120_000`.
4. Run the suite again, and expect `0 fail`.
