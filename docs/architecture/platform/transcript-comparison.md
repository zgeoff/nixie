# The transcript comparison

The transcript comparison checks that v2 sends the model what v1 sent, apart from the differences
the repo's owner accepted. One scripted conversation runs through both. Its replies are fixed, and
its text is invented. Its steps cover pictures, a pasted text, a late answer, a question the user
puts off, a task, a search, a reminder, a forgotten message and a compaction. The package is
`migration/v1-comparison`.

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

v2 draws its short IDs in an order that changes from one run to the next, so the comparison masks
each short ID in v2's half that sits in an attribute, a result's field or code, and every record
that a call cites. It can't tell whether v2 cites the right record. Both halves run on a clock that
stands still until the script moves it. The comparison masks nixie's version and the model's name in
the status lines, because each release changes v2's version, and each half names its own scripted
model.

The comparison strips the `mcp__nixie__` prefix from v1's tool names, because v1's harness added
that prefix and the model was told nothing about it.

An entry that waits for a step of the build names the step by its label. Only `10c` still has
entries. It is the review of v2's prompts beside v1's, once the comparison covers the whole script.

Give each entry one of these reasons:

- a decision of the repo's owner;
- the step of the build that removes it;
- a feature that v2 doesn't have yet;
- a choice still open.

## Run it

Run `bun run comparison` from the repo root. The comparison is a unit test, so CI runs it on every
pull request. Steps 1 to 4 run while the test file loads, so that the test stays under its time
limit on a busy machine. The test carries on from a copy of the store after step 4, so v2 restarts
between steps 4 and 5, where v1 didn't. If v2 starts to tell the model of a restart, step 5 differs.

The comparison fails in three cases:

- A difference that no entry lists, such as a part whose text changed. The failure prints the part,
  its step of the script and its text, with the digest an entry would pin.
- A listed part that matched nothing, because v1 and v2 now agree there, or because the part's text
  changed. Remove the part, or pin its new text.
- An entry whose step of the build is in `doneSteps`. The step should have removed the difference:
  remove the entry, or fix v2.

When a step of the build is done, add it to `doneSteps`. Add a difference to the list only after the
repo's owner accepts it. A difference that has none of the reasons above is a defect in v2.

## v1's half

v1's half is a recording, so it goes out of date when the script changes or when v1 changes what it
sends the model. Either change calls for a new recording, which the
[runbook for recording v1](../../runbooks/record-v1-for-the-comparison.md) makes. The recorder masks
v1's random IDs, which would otherwise differ between two recordings of the same v1 commit.

When you change the script, change both drivers, record v1 again and update the expected differences
in the same change.
