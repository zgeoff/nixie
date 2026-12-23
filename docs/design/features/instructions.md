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
| The prompts tell the assistant to check the log before it calls a message lost, and that task names and briefs are data                 | kept    | Neither line is in v2 yet                                                                                                   |
| You change the persona and the prompts in files, and no page shows them                                                                 | changed | The page takes the place of the files                                                                                       |
| The safety part says that pasted and dropped text, and pictures and recordings that arrived the same way, aren't your own words         | kept    | v2 keeps the marks and has yet to show them to the model                                                                    |
| The prompt that writes a compaction summary can be changed too                                                                          | kept    |                                                                                                                             |

## Operations

`instructions.read` and `instructions.change` exist, for you alone. The rest is new, with the
assistant's access.

```ts
// instructions.read, for you and the conversation
{ prompt: 'session' }
// => { parts: [{ name: 'safety', text, isBuiltIn: true }], template, version: 6 }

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

- The card shows the reason, the new text of that part as an editable line, and what it replaces.
- When the change leaves out the safety part, the card and the page say so before you agree.
- The distribution's rules hold the starting answer: the assistant's change to the persona or a
  prompt asks.

## When a change arrives

- The turn that made the change ends on the old prompt. The next turn opens a new transcript with
  the new one, by the loop's own `definitions` opening.
- Several edits before the next turn open one new transcript.
- A task in the middle of a task run finishes it on the prompt it opened with.

## Prompt parts from features

A feature's guidance lives in its tool descriptions. The distribution words what spans features
through `places` and `safetyDelivered`, which exist. A part shows only when the model can reach one
of its features:

```ts
instructions({
  places: {
    notes: { text: 'Put long or changing text in the notebook.', features: ['notebook'] },
  },
});
```

## Needs from the core

- **Agent:** the compaction prompt as a third prompt that can be changed. The `definitions` opening
  and the transcript that keeps its prompt are built.
- **Versions helper:** reading older versions of an item, which it has.
- **Tools loaded on demand:** `features` in the prompt's context counts a feature as reachable when
  its tools can be loaded, not only when they are. Otherwise loading a tool would change the prompt
  and open a new transcript.

```ts
renderSession({ owner, features: surface.reachableFeatures }); // NEW
```
