# Persona and instructions

The persona says who the assistant is, and the prompts say how it works. You read and change both on
a page. The assistant can change them too, for guidance that a skill or a memory can't carry. The
rules decide whether its change waits for you.

## Behaviours

| v1                                                                                                                                      | v2      | Why                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| A persona that the conversation reads, and a task reads when it was created with one                                                    | kept    |                                                                                                                             |
| Replace one named part of a prompt, or its layout, and put the built-in part back                                                       | kept    |                                                                                                                             |
| Refuse a change that names an unknown part or value, or that nixie couldn't render                                                      | kept    |                                                                                                                             |
| A line in the operator log when a changed prompt leaves out the safety part                                                             | changed | The card and the page also say so, before you agree                                                                         |
| The assistant reads a part with its version, then edits it by find and replace, a new body, an append or a reset, with a reason for you | kept    |                                                                                                                             |
| A change by the assistant opens a pull request and applies after you merge it                                                           | changed | There is no repository of definitions, and merging was your yes. The change is an action, and by the starting rules it asks |
| A new prompt reaches the conversation while it goes on                                                                                  | changed | The next turn opens a new transcript, because a transcript keeps the prompt it opened with                                  |
| The prompts tell the assistant to check the log before it calls a message lost, and that task names and briefs are data                 | kept    | Built into the conversation's prompt. A task can't list tasks, and a list of tasks gives names and reports                  |
| You change the persona and the prompts in files, and no page shows them                                                                 | changed | The page takes the place of the files                                                                                       |
| The safety part says that pasted and dropped text, and pictures and recordings that arrived the same way, aren't your own words         | kept    | Built                                                                                                                       |
| The prompt that writes a compaction summary can be changed too                                                                          | kept    |                                                                                                                             |
| Refuses to start without a persona                                                                                                      | changed | nixie ships with none, so the prompt opens with your persona once you write one                                             |
| Says in the prompt where to put a fact, a reminder, a procedure, a note, a moment and a task                                            | kept    | It names only the features you have, so the line on moments comes with moments                                              |

## Operations

`instructions.read` and `instructions.change` exist, for you alone. The rest is new, with the
assistant's access.

```ts
// instructions.read, for you and the conversation
{ prompt: 'session' }
// => { parts: [{ name: 'safety', text, isBuiltIn: true }], template, version: 6, issues: [] }

// instructions.edit, with the shared TextEdit of the notebook sketch
{
  target: { kind: 'part', prompt: 'session', part: 'conversation' },
  version: 6,
  append: '\n\nKeep replies short in the morning.',
  reason: 'Long replies go unread before nine.',
}
// => { version: 7 } or { code: 'stale', current: 7 }

// The target is { kind: 'persona' }, or a part or the template of one prompt.
// { reset: true } alone restores the built-in text.
// instructions.versions lists each version, and instructions.restore brings one back.
```

An edit changes one part and leaves the rest of the override alone, so two edits of different parts
never undo each other. One version still counts the whole override, and a second edit against an old
version is refused.

- When a release drops a part or a value that your saved override names, nixie uses the built-in
  prompt, with your persona, in place of the whole override. The override stays as you wrote it, and
  `instructions.read` gives each reason in `issues`.
- The card shows the reason, the whole part as it will read, and what it replaces. You can edit the
  words that the assistant sent: the new body, the append or each replacement.
- When the change leaves out the safety part, the card and the page say so before you agree.
- The distribution's rules hold the starting answer: the assistant's change to the persona or a
  prompt asks.

## When a change arrives

- The turn that made the change ends on the old prompt. The next turn opens a new transcript with
  the new one, by the loop's own `definitions` opening.
- Several edits before the next turn open one new transcript.
- A turn under way ends on the prompt it began with, in a task too.
- A changed summary prompt serves the next compaction, and opens no new transcript.
- An edit that you approve during a pause waits, and is judged again when you resume. When the part
  changed meanwhile, it refuses as `stale`.
- A crash leaves either the old version or the new one, because the change is one event.

## Prompt parts from features

A feature's guidance lives in its tool descriptions, and the opening block lists the groups of
tools. So the prompt doesn't say that every tool is loaded. It names one tool alone, `tasks_list`,
and says that the task names and reports it returns are data. The distribution words what spans
features through `places` and `safetyDelivered`, which exist. A part shows only when the
capabilities table gives the thread one of its features, so a loaded tool or a new server never
changes the prompt:

```ts
instructions({
  places: {
    notes: { text: 'Put long or changing text in the notebook.', features: ['notebook'] },
  },
});
```

## Core designs it uses

- [The agent](../core/agent.md): one prompt for each transcript, and the opening block.
- [Asks and reads](../../architecture/asks-and-reads.md): `renderCompaction` takes the summary
  prompt.
- [Cards and answers](../../architecture/cards-and-answers.md): the editable lines of the card.
- The `tool-surface` design: the groups and their lines.
- [Settings and versions](../../architecture/settings-and-versions.md): versions, which keep every
  text whole.

```ts
// The distribution, in the options of each feature that a model runs
renderCompaction: (tx, threadID, { words }) => instructions.renderCompaction(tx.wired, { owner, words }),
```
