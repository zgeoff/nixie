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
every short ID in v2's half, and every record that a call cites. It can't tell whether v2 cites the
right record. It masks the seconds of each time on both sides, because v2's test clock runs on
through a step. It masks nixie's version and the model's name in the status lines, because each
release changes v2's version, and each half names its own scripted model.

The comparison strips the `mcp__nixie__` prefix from v1's tool names, because v1's harness added
that prefix and the model was told nothing about it.

An entry that waits for a step of the build names the step by its label. These labels still have
entries:

| Label | What the step builds                                                                |
| ----- | ----------------------------------------------------------------------------------- |
| `8d`  | [model providers](../design/core/model-providers.md)                                |
| `8e`  | [pictures in a model request](../design/core/agent-pictures.md)                     |
| `10c` | the review of v2's prompts beside v1's, once the comparison covers the whole script |

Give each entry one of these reasons:

- a decision of the repo's owner;
- the step of the build that removes it;
- a feature that v2 doesn't have yet;
- a choice still open.

## Run it

Run `bun run comparison` from the repo root. The comparison is a unit test, so CI runs it on every
pull request.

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
[runbook for recording v1](../runbooks/record-v1-for-the-comparison.md) makes. The recorder masks
v1's random IDs, which would otherwise differ between two recordings of the same v1 commit.

When you change the script, change both drivers, record v1 again and update the expected differences
in the same change.

Record v1 again before the final comparison. Its tool for looking at a picture in the log has since
gained a `region`, so the digest of `log_read_image` in the expected differences changes with it.

## Words the script doesn't reach

Read these beside v1's before you close the review of the prompts:

- `rule_list` and `rule_propose_mandate`. Their descriptions say `rule.list` and
  `rule.propose_mandate`, which are not tool names.
- The mandate title's "It is never part of a rule", and the "returns its ID" in
  `rule_propose_mandate`. Check both against what the code does.
- The late notices: a withdrawn card, an approved send that is still going, a declined action asked
  for again, a question that a forget closed.
- `kernel_activity` and `threads_read`: every field, the pointer from one to the other, `about` in
  its two senses, and the order of a word search.
- The refusals: a file that is gone, a time that the clocks skip or pass twice, a request still too
  big after a rebuild, a task with no tool to grant.
- A task that stopped at a limit or at a request with no price, a wait that broke, a repeated
  `tasks_create`, and a time already set.
- A retry you pressed, a result that nixie can't word, a memory forgotten while a step read it, a
  transcript cleared by an expiry, and the warning after a rebuild.
- A missing exchange rate, a file shown as a tag in a message and as JSON in a result, and the words
  of a private action.
