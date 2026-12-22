# The transcript comparison

The transcript comparison checks that v2 sends the model what v1 sent, apart from the differences
the repo's owner accepted. One scripted conversation runs through both. Its replies, clock and IDs
are fixed, and its text is invented. Its steps cover pictures, a pasted text, a late answer, a
question the user puts off, a task, a search, a reminder, a forgotten message and a compaction. The
package is `migration/v1-comparison`.

## What it compares

| Part                 | Where                                                                  | What it holds                                                                                                  |
| -------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| v1's half            | `src/recording/v1-transcript.txt` and `src/recording/v1-requests.json` | every request v1 sent the model, as text to read and as JSON for the comparison                                |
| v2's half            | `src/test-utils/run-v2-conversation.ts`                                | the same script, run through the standard distribution's test host                                             |
| Expected differences | `src/comparison/expected-differences.json`                             | each difference the comparison accepts, with its reason, and `doneSteps`, the steps of the build that are done |

The comparison lines the two runs up by the steps of the script, numbered from 1. In each step, each
system prompt and tool that only one side's requests had counts as a difference, and so does each
message that only one side added. A message whose text differs counts twice: once for each side. A
prompt or a tool that only some of a step's requests had is marked as such, so a tool that one side
drops partway through a step differs too.

Each entry of the expected differences lists its parts. Each part pins its exact text by its
`digest`, the start of the text's SHA-256, and lists in `steps` the step of each time it differs. A
part that differs once more than its `steps` say fails the comparison.

v2's short IDs after the task starts change from one run to the next, so the comparison masks every
short ID in v2's half. It can't tell whether v2 cites the right record.

The comparison strips the `mcp__nixie__` prefix from v1's tool names, because v1's harness added
that prefix and the model was told nothing about it.

Give each entry one of these reasons:

- a decision of the repo's owner;
- the step of the build that removes it;
- a feature that v2 doesn't have yet;
- a choice still open.

## Run it

Run `bun run comparison` from the repo root. It runs in the heavy test lane, and CI runs it on each
push to `v2/standard`.

The comparison fails in three cases:

- A difference that no entry lists, such as a part whose text changed. The failure prints the part,
  its step of the script and its text, with the digest an entry would pin.
- A listed part that matched nothing, because v1 and v2 now agree there, or because the part's text
  changed. Remove the part, or pin its new text.
- An entry whose step of the build is in `doneSteps`. The step should have removed the difference:
  remove the entry, or fix v2.

When a step of the build is done, add it to `doneSteps`. Add a difference to the list only after the
repo's owner accepts it. A difference that traces to no decision is a defect in v2.

## Record v1 again

Record v1 again when you change the script, or when v1 changes what it sends the model. From the
repo root, run the command with the path of a clean checkout of v1, such as a worktree of `main`.
Then format `v1-requests.json`, because the formatter rejects the layout that the command writes:

```sh
bun run comparison:record-v1 <v1-checkout>
bunx --no-install oxfmt migration/v1-comparison/src/recording/v1-requests.json
```

`comparison:record-v1` copies the v1 driver, `recorder/v1-recorder.ts`, into the checkout, runs it,
then removes it. It masks v1's random IDs and writes both files of v1's half. Add `--check` to
compare a new run with the recording and write nothing.

Update the expected differences in the same change as the recording. When you change the script,
change both drivers in that change too.
