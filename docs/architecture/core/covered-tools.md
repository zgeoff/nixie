# Covered tools

A [skill](./skills.md) lists the tools it covers in a `covered-tools` key of its `SKILL.md`
frontmatter, nixie's own field beside the Agent Skills fields. When the model calls a covered tool
and its current context has not seen the covering skill, the call does not run, and its error result
holds the skill's instructions. The model reads them, then calls the tool again. A skill holds how
the user does a recurring job, such as writing a memory item. A compaction drops what the model read
before it. The gate puts the instructions back in front of the model before the call takes effect.
`modules/tools` owns the gate and `modules/skills` owns the lookup. `modules/tools` never imports
`modules/skills`, so the server wires the lookup into the tool endpoint.

```yaml
covered-tools:
  - memory.remember
  - mcp__nixie__memory_edit
```

- An entry names one tool exactly, by its nixie name or its SDK name. There are no patterns. An
  entry that names a renamed tool by its old name covers the tool under its new name. Nothing checks
  an entry against the registry, so an entry that names no tool covers nothing.
- The seed checks the key as [the definitions](./definitions.md#skills) describes.
- A vendored skill's `covered-tools` counts like the user's own, because the user reviews the skill
  before merging it, and [the review report](./skills.md#vendored-skills) lists the key.

## The gate

The gate is one of [the call steps](../connectors/tool-calls.md#the-call-steps). It runs for a tool
on the tool run's list, after the input schema check and before the tool's `resolveInput`, the
decision point, any charge and any queued action. A call that shows a skill never reaches the
decision point, a charge or the queue, so it opens no approval question for a call the model is
about to change. A tool missing from the list skips the gate and gets the scope denial, so the gate
never reveals a skill for a tool the tool run lacks.

- The gate picks from the skills that `skill.read` would return, through the same lookup: the
  thread's [pin](./skills.md#the-pin), kept to the tool run's own list for a job run or a worker
  run. When the thread has no pin yet, the lookup records it, as a first `skill.read` would. The
  gate shows only skills on the skill list, and never asks the decision point about `skill.read`, as
  the catalog never does.
- The server keeps a map in memory from each skill hash to the tools that version covers, because a
  version never changes. Once the map holds each pinned version, a call of a tool that no pinned
  skill covers reads the pin and no skill file.
- The endpoint writes the call record, with no decision, and its error result in one write
  transaction, so the call never holds a slot of its task run's call cap, which
  [task runs](./started-tasks.md#task-runs) covers. The result holds nixie's sentence, then each
  skill's name, version, file list and body inside `tool-result` markers, and its content counts as
  `untrusted`, because a vendored skill holds someone else's text.
- When several unseen skills cover one tool, one result holds as many as fit, in name order, and the
  next call of the tool shows the rest. The whole result stays within 30,000 characters, under the
  guest's 12,000-token tool output limit, so the checks cap a covering skill's body at 24,000
  characters. nixie cuts its own values, such as a secret, out of the skill's text before it
  measures the result, because each cut leaves a marker that can be longer than the value. When the
  cuts take one skill past the limit alone, nixie cuts that skill's body short and says so.
- The gate skips a call under a conversation's or a job run's own token, because such a call has no
  record of the skills its context has seen. It also skips an approved call that runs later, because
  the model passed the gate when it made that call.
- Two calls that both find a skill unseen both show it, and neither runs.

## When a skill counts as seen

The context has seen a skill version, by name and skill hash, once one of these results commits:

- the result of a call that showed the skill. A failed write marks nothing.
- a `skill.read` result that returns the skill's whole body. A read of one file of the skill, with a
  path, marks nothing, and so does a result the recorder replaced with a refusal.

Either result reaches the model as its record holds it, with nixie's own values cut out, and the
skill counts as seen in that form. Counting it unseen would show it again on every call of the tool.

A reload that moves the skill to a new hash makes it unseen, so the next covered call shows the new
version.

Each turn attempt, one try of a step's model turn, keeps its context's seen skills in memory, seeded
from `skillsSeen` in the newest `model.turn_ended` of the same session, as the session's image tally
is. A turn that opens a new session starts with none: the first turn, a compaction, a forget that
invalidates the session, a persona change, a lost session and a rebuild. Conversation turns and
job-run turns take this path, through the sandbox runner. A record from an earlier release that has
no `skillsSeen` reads as none.

Each result frame of the guest marks the point a resumed session starts from. The turn's
`model.turn_ended` commits the seen skills as of the last result frame. A skill seen after that
frame drops out with the rest of the turn, which no session keeps. A step that fails commits no
`model.turn_ended`, so its rerun starts from the last committed turn, the boundary its session
resumes at.

A worker run starts with no seen skills and keeps them for its life without committing them, because
its one model loop is its context and it never resumes or compacts. Its skill list holds each skill
of the caller's list that covers a tool the call names, as [skill lists](./skills.md#skill-lists)
describes, so a worker is shown the caller's rules for its tools even when its call names no skill.

## What the gate leaves out

- A started task or a call, which holds no skill list.
- Two calls of a covered tool side by side in one model message: the second can pass before the
  model has read the first one's result.
- Coverage by pattern, and coverage of anything but tools.
- Skills in coding sessions, which a coding adapter's own harness owns.
