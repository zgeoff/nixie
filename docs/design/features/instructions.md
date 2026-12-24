# Persona and instructions

The persona says who the assistant is, and the prompts say how it works. nixie ships with its own
prompts and no persona. You read and change all of them on one page, a part at a time.

The assistant can suggest a change too, for guidance that a skill or a memory can't carry. By the
starter rules you get a card with its reason and the words, and nothing changes until you approve
it.

## The whole feature in code

What is marked `NEW` isn't built. Instructions owns it, unless the comment names another feature.

```ts
await act('instructions.read', { prompt: 'session' }); // NEW: prompt. Today it reads all at once
// → { prompt: 'session', version: 6, isUsed: true, issues: [],
//     parts: [{ name: 'conversation', builtIn, yours, values: ['owner.name'] }, …],
//     template: { builtIn, yours: null, values: ['parts.safety', …] } }

await act('instructions.edit', {
  // NEW, in place of instructions.change
  prompt: 'session',
  part: 'conversation',
  version: 6, // the version it read, or null when nothing was changed yet
  append: '\n\nKeep replies short in the morning.', // or body, or changes
  reason: 'Long replies go unread before nine.', // the assistant gives one. You needn't
});
// → { version: 7, issues: [] }

await act('instructions.edit', { prompt: 'session', part: 'safety', version: 7, reset: true });
await act('instructions.edit', { prompt: 'persona', version: 2, body: 'You are Wren. …' });

// Yours alone
await act('instructions.versions', { prompt: 'session' }); // NEW
```

```ts
// modules/instructions
export function instructions(options: InstructionsOptions) {
  const registry = buildPromptRegistry(options); // session, task, and what options.prompts adds
  const prompts = createPromptVersions(); // @heynixie/versions: the persona, and each prompt

  const kit = defineFeature<InstructionsTables>()({
    name: 'instructions',
    subjects: { prompt: { shortIDPrefix: 'prm' } },
    migrations: [...prompts.migrations],
  });
  // …operations

  return {
    feature,
    renderSession, // ({ owner, features }) → the conversation's prompt
    renderTask, // ({ owner, task, hasPersona }) → a task's
    // NEW. (prompt, values) → one that options.prompts adds. Its parts may name the persona
    render,
    readPersona, // NEW. The persona alone, for the working line
  };
}
```

```ts
// The distribution
const instructing = instructions({
  isOwner, // NEW
  places: { placementNote: { text: '\n- Write a note for research…', features: ['notebook'] }, … },
  safetyDelivered: { text: '\n\nA message that a task delivers…', features: ['tasks', 'reminders'] },
  prompts: { // NEW. Prompts of other packages, which you can then change as well
    compaction: COMPACTION_PROMPT, // NEW, the agent's: its words that ask for a summary
    call: CALL_PROMPT, // NEW, the calls feature's
  },
});

// In the options of the conversation and of tasks. The agent takes this today, and neither feature
// passes it on yet. NEW for both.
renderCompaction: async (_tx, _threadID, { words }) =>
  instructing.render('compaction', { 'summary.words': String(words), ...ownerValues }),

// Who may call what
'instructions.read': ['you', 'conversation'], // NEW: 'conversation', here and below
'instructions.edit': ['you', 'conversation'],
'instructions.versions': ['you'],

// No starter rule allows instructions.edit, so the assistant's change asks. Yours never does.
```

## What changes from v1, and why

- **Your approval in nixie puts a change in force.** In v1 the assistant's change opens a pull
  request, and your merge is the yes. nixie keeps no repository for it now, so the card shows what
  the pull request did.
- **The persona and the prompts have a page.** In v1 they are files, and nothing shows you the
  prompt that is in use.
- **nixie starts without a persona.** v1 refuses to. The prompt opens with your persona once you
  write one.
- **A changed prompt opens a new transcript at the next turn.** v1 changes the prompt under a
  conversation that goes on. A transcript keeps the prompt it opened with, so you can always see
  what the assistant was told.
- **The card and the page also say when a change replaces or leaves out the safety part.** v1 says
  it only in the operator's log, after the change.
- **A part that a feature needs says so itself,** through `places`, `safetyDelivered` and `prompts`.
  A nixie without the notebook has no line about notes.

Everything else stays as in v1. These behaviours are easy to miss:

- Only the conversation can suggest a change. A task can't read or change a prompt.
- An edit changes one part and leaves your other parts alone. One version still counts the whole
  prompt, so a second edit from an old version is refused.
- A change is refused when it names a part or a value that the prompt doesn't have.
- A task made without the persona has none, whatever its prompt says.
- The operator's log gets a `prompts.safety_missing` line at each start and after each change, with
  every prompt whose safety part is replaced or left out.
- The persona has no built-in text to go back to. An empty one removes it.

### What shouldn't come along

- **The pull request, its pending state, and the host's commands that list, approve and reject
  one.** A card does all of it.
- **The value `task.reportTargetSentence` and the list of retired names.** They serve only a prompt
  that you bring from v1, so the import takes them out as it converts the text.

## Choices only you can make

1. **Should nixie tell you when an upgrade stops using one of your prompts?** An upgrade can drop a
   part that your version names. nixie then uses the built-in prompt with your persona, and keeps
   yours as you wrote it. Today only the page would say so, and you would notice when the assistant
   behaves differently. My pick is yes: a line on the health page names the prompt until you fix it.
   It costs one check. The other way leaves it to the page.

## The detail a builder needs

### Operations

```ts
// instructions.read
{ prompt: 'persona' | 'session' | 'task' | /* a key of options.prompts */ string; version?: number }
// → for the persona
{ prompt: 'persona'; version: number | null; text: string }
// → for a prompt
{
  prompt: string;
  version: number | null; // null when you never changed it
  isUsed: boolean; // false when it has issues, and the built-in prompt serves
  issues: { path: string[]; message: string }[];
  safety: 'built-in' | 'replaced' | 'left-out' | null; // null: the prompt has no safety part
  // The built-in text stays beside yours. values is what {{ … }} may name there
  parts: { name: string; builtIn: string; yours: string | null; values: string[] }[];
  template: { builtIn: string; yours: string | null; values: string[] };
}

// instructions.edit: TextEdit is the shared one that the notebook page shows
{ prompt: string; part?: string; version: number | null; reason?: string }
  & (TextEdit | { reset: true })
// → { version: number; issues: Issue[] }
// refuses:
{ code: 'stale'; current: number | null }
{ code: 'unchanged' }
{ code: 'no-match' | 'many-matches'; change: number }
{ code: 'damaged'; detail: string }

// instructions.versions
{ prompt: string }
// → { versions: { version; atMs; actorID; isForgotten: boolean }[] }, newest first
```

- `part` is needed for every prompt but the persona. `_template` names the layout, which puts the
  parts in order.
- `changes` and `append` work on the text in force. On a part that you never changed, that is the
  built-in text, and the result is stored whole.
- `reset` stands alone, and drops your text for that part. It isn't valid for the persona.
- **An edit is refused for an issue that it brings, and never for one that was there.** When an
  upgrade drops two parts, you can reset them one after the other. `reset` takes a part that is no
  longer in the prompt. The answer lists the issues that are left.
- `reason` is required from everyone but you, through `isOwner`. It stays in the action, where the
  page finds it. The operation lists `reason` and the text in `content`, so no rule can read them.
- To go back to an older version, read it and send its text as an edit. That needs no operation of
  its own.
- **Impact.** An edit stays inside nixie, changes data and is `undoable: false`, because the
  assistant has acted on the prompt by the time you change it back. The starter rule for changes
  that can be undone then doesn't cover it. An edit closes an older card for the same prompt. The
  card waits 14 days.

### The card

```text
Add to the end of "conversation" in the prompt of the conversation
  Why                     Long replies go unread before nine.
  Text to add             [ Keep replies short in the morning. ]     edit
  The part as it is now   …
  Safety                  This change leaves out the safety part.    only when it does
```

The three kinds of edit have the labels of the [card for a skill](skills.md#the-card-for-an-edit). A
reset shows the text that goes and the built-in text that comes back. The card's `basis` is the
version.

### What is stored

Each change is an event of `@heynixie/versions` with the whole persona or the whole override sealed,
and its version in clear. The tables `instructions_prompt_items`, `_versions`, `_changes` and
`_flags` are built. Nothing here needs a new event or table. The built-in texts are code and leave
no event.

### What the assistant is told, and when

- A turn ends on the prompt it began with, in a task too. The next turn opens a new transcript with
  the new prompt. Several edits before that turn open one new transcript.
- A change to `compaction` serves the next summary, and a change to `call` the next call. Neither
  opens a transcript.
- A part from `places` shows when the capabilities table gives the thread one of its features. A
  tool that loads later, or a server that comes and goes, never changes the prompt.
- The session prompt names one tool alone, `tasks_list`, and says that the names and reports it
  returns are data. Every other tool explains itself in its description.

### The page

`/instructions` shows the persona first, then each prompt with its parts in order.

- A part shows its text, whether it is built in or yours, and an editor. For one of yours, it marks
  what differs from the built-in text and offers a reset.
- A note at the top says when a prompt isn't used and which part or value is gone, with a reset
  beside each.
- It says when the safety part is replaced or left out.
- The history lists each version, who made it and why, with the changed words. "Use this text" puts
  one part of an old version into the editor.

### When something happens in the middle

- **The prompt changes while a card waits.** The card closes, because it was made from an older
  version. The assistant reads the prompt and asks again.
- **The assistant edits the same prompt again while a card waits.** The new card takes the place of
  the old one, and the assistant is told that the first edit didn't happen. When it still wants that
  one, it asks again after your answer.
- **You approve a card during a pause.** The change waits for the pause to end, and is checked again
  then.
- **nixie stops during an edit.** The old version or the new one is in force, because a change is
  one event.
- **You forget a prompt.** Its versions go, and the built-in prompt serves from the next turn. After
  you forget the persona, the prompt opens without one.

## How it's built

Built: the persona and overrides with versions, the session and task prompts, `places`,
`safetyDelivered`, and the step that uses the built-in prompt when yours has issues. The steps left:

1. Replace `instructions.change` with `instructions.edit`, once the shared `TextEdit` exists, and
   change the callers of the old one with it.
2. Give the conversation `instructions.read` and `instructions.edit`, with the reason and the card.
3. Add `prompts` and `render`. Move the agent's summary words into `COMPACTION_PROMPT`, so there is
   one copy, and pass `renderCompaction` on through the conversation and tasks.
4. Add `readPersona`, and take the helper that names a thread's features out of the app into this
   package.
5. Move the retired names and `task.reportTargetSentence` into the import.
6. Add `instructions.versions` and the page.

These v1 tests on `main` hold behaviour to carry over, all in `modules/prompts/src/prompt/`:
`build-prompt-edit`, `build-prompt-edit-tool`, `build-prompt-read-tool`, `check-prompt-override`,
`collect-prompts-without-safety`, `compaction-prompt`, `render-prompt`, `session-prompt` and
`task-prompt`, each a `.test.ts`. The tests of pull requests stay behind.

New tests to write:

- An edit from version 6 is refused once version 7 is in force, and an edit of another part from
  version 7 keeps both changes.
- With an override that names two dropped parts, a reset of each brings the override back in use.
- A summary request ends with your words after you change `compaction`.

Add a `feature-instructions` map to `bun verify` with these journeys:

- You write a persona, and the next turn opens a transcript that begins with it.
- The assistant suggests a line for one part. You change the words on the card and approve it, and
  the page shows your words, the reason and the version before.
- You replace the safety part on the page, read the warning, and reset it.
