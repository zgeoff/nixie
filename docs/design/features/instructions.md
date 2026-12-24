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

await act('instructions.list', {}); // NEW. Each prompt here, and each that you changed
// → { prompts: [{ prompt: 'session', version: 7, isHere: true, isUsed: true, safety: 'built-in' }, …] }

// Yours alone
await act('instructions.versions', { prompt: 'session' }); // NEW
```

## What changes from v1, and why

- **Your approval in nixie puts a change in force.** In v1 the assistant's change opens a pull
  request, and your merge is the yes. nixie keeps no repository for it now, so the card shows what
  the pull request did.
- **The persona and the prompts have a page.** In v1 they are files, and nothing shows you the
  prompt that is in use.
- **nixie starts without a persona.** v1 refuses to. The prompt opens with your persona once you
  write one.
- **Two suggestions for one prompt wait on two cards.** v1 puts both in one pull request, so you
  take both or neither. Here you answer each by itself, and one never drops the other.
- **The card and the page say when a change replaces or leaves out the safety part.** The operator's
  log says it too.
- **A part that a feature needs says so itself,** through `placements`, `safetyDelivered` and
  `prompts`. A nixie without the notebook has no line about notes.

Everything else stays as in v1. These behaviours are easy to miss:

- Only the conversation can suggest a change. A task can't read or change a prompt.
- An edit changes one part and leaves your other parts alone.
- A changed prompt opens a new transcript at the next turn.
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

1. **Should nixie tell you when an upgrade stops using a prompt you wrote?** An upgrade can drop a
   part that your prompt names. nixie then uses the built-in one and keeps yours. My pick is yes,
   with one line on the health page until you fix it. In v1 a line in the operator's log says it.

## The detail a builder needs

### The module and its wiring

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
    readPersona, // NEW. (wired) → the persona alone, for the working line
  };
}
```

```ts
// The distribution
const instructing = instructions({
  isOwner, // NEW
  // NEW. prompts is one line of text, such as 'session, task', because a log field holds no list
  onSafetyMissing: (prompts) => log('prompts.safety_missing', { prompts: prompts.join(', ') }),
  // placements is NEW as a name. It is places today, and Places is a feature
  placements: { placementNote: { text: '\n- Write a note…', features: ['notebook'] }, … },
  safetyDelivered: { text: '\n\nA message that a task…', features: ['tasks', 'reminders'] },
  prompts: { // NEW. Prompts of other packages, which you can then change as well
    compaction: COMPACTION_PROMPT, // NEW, exported by the agent: its words that ask for a summary
    call: CALL_PROMPT, // NEW, the calls feature's. It joins when that feature is built
  },
});

// In the options of the conversation and of tasks. The agent takes this today, and neither feature
// passes it on yet. NEW for both.
renderCompaction: async (_wired, { words }) =>
  instructing.render('compaction', { 'summary.words': String(words), ...ownerValues }),

// Who may call what
'instructions.list': ['you', 'conversation'], // NEW
'instructions.read': ['you', 'conversation'], // NEW: 'conversation', here and below
'instructions.edit': ['you', 'conversation'],
'instructions.versions': ['you'],

// No starter rule allows instructions.edit, so the assistant's change asks. Yours never does.
```

### Operations

```ts
// instructions.list, which holds no text
{}
// → { prompts: { prompt: string; version: number | null; isHere: boolean; isUsed: boolean;
//     safety: 'built-in' | 'replaced' | 'left-out' | null }[] }
// isHere is false for one that you changed and this nixie doesn't have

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
  // The built-in text stays beside yours. values is what {{ … }} may name there. builtIn is null for
  // a part of yours that the prompt no longer has
  parts: { name: string; builtIn: string | null; yours: string | null; values: string[] }[];
  template: { builtIn: string | null; yours: string | null; values: string[] };
}
// refuses:
{ kind: 'no-prompt'; prompts: string[] } // the names it can read
{ kind: 'no-version'; current: number | null } // forgotten, damaged or never written

// instructions.edit: TextEdit is the shared one that the notebook page shows
{ prompt: string; part?: string; version: number | null; reason?: string }
  & (TextEdit | { reset: true })
// → { version: number; issues: Issue[] }
// refuses:
{ kind: 'stale'; current: number | null } // kind is NEW. The built refusals say code
{ kind: 'unchanged' }
{ kind: 'no-match'; change: number }
{ kind: 'many-matches'; change: number; count: number } // how many times it matched
{ kind: 'too-long' } // the edit passes 1,048,576 characters, v1's limit for a file of prompts
{ kind: 'issues'; issues: Issue[] } // NEW. The part or the value that the edit names isn't there
{ kind: 'hidden-character'; codePoint: string } // NEW. Never for you
{ kind: 'damaged'; detail: string }

// instructions.versions
{ prompt: string } // refuses as instructions.read does
// → { versions: { version; atMs; actorID; reason: string | null; isForgotten: boolean }[] }
```

- `part` is needed for every prompt but the persona. `_template` names the layout, which puts the
  parts in order.
- `changes` and `append` work on the text in force. On a part that you never changed, that is the
  built-in text, and the result is stored whole. They apply to the text as it is when the edit
  lands, so two edits that wait on cards both land. A `find` that no longer matches is refused.
- A `body` or a `reset` is refused as `stale` when that part has changed since `version`. The check
  compares the part as it was at that version with the part now, so a change to another part never
  gets in the way.
- `reset` stands alone, and drops your text for that part. It isn't valid for the persona.
- **An edit is refused for an issue that it brings, and never for one that was there.** When an
  upgrade drops two parts, you can reset them one after the other. `reset` takes a part that is no
  longer in the prompt. The answer lists the issues that are left.
- The issues are all of them, not the first kind found, so a reset of one never seems to bring the
  next.
- An edit that leaves the text in force as it is, or a reset of a part you never changed, is refused
  as `unchanged`.
- **You see every character that you approve.** An edit from anyone but you is refused when its new
  words or its reason hold a character that shows as nothing or turns the text around, because the
  card can't show it. Half of a character counts, because two changes can join halves into a hidden
  one. Skills refuses the same characters. An emoji joined from several, such as a family, holds a
  hidden one, and so does a flag such as England's. So the assistant can't write either here. You
  can.
- nixie writes line endings and accents in one form before it checks the edit. The checks, the store
  and the prompt all use that one text.
- `reason` is required from everyone but you, through `isOwner`. It is sealed with the version, so
  `instructions.versions` gives it and a forget takes it. The operation lists `reason` and the text
  in `content`, so no rule can read them.
- To go back to an older version, read it and send its text as an edit. That needs no operation of
  its own.
- **Impact.** An edit stays inside nixie, changes data and is `undoable: false`, because the
  assistant has acted on the prompt by the time you change it back. The starter rule for changes
  that can be undone then doesn't cover it. The card waits 14 days, and no card closes another.

### The card

```text
Add to the end of "conversation" in the prompt of the conversation
  Why                     Long replies go unread before nine.
  Text to add             [ Keep replies short in the morning. ]     edit
  The text now            …                                          unless the part is empty
  Safety                  This change leaves out the safety part.    only when it does
```

An edit with changes shows "Find" and "Replace it with" for each. A whole new text shows "New text".
You can change each box that holds new words. A reset shows the text that goes and the built-in text
that comes back. The card's `basis` is the prompt's version now, so the card is drawn again after
any change to it.

### What is stored

Each change is an event of `@heynixie/versions` with the whole persona or the whole override sealed,
and its version in clear. The tables `instructions_prompt_items`, `_versions`, `_changes` and
`_flags` are built. Nothing here needs a new event or table. The stored body changes in two ways: it
gains `reason`, and `prompt` takes any text in place of `session` or `task`. An override of a prompt
that this nixie doesn't have, such as `call` in one with no calls, is kept and left unused, and the
page lists it as such. The built-in texts are code and leave no event.

### A prompt that another package brings

```ts
// NEW, in the instructions module
interface AddedPrompt {
  readonly values: readonly string[]; // what render must be given. persona is filled in when named
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string;
}

// NEW, a plain export of the agent, whose own summary request uses the same words. The names are
// v1's, so an override that you bring over still fits.
export const COMPACTION_PROMPT = {
  values: ['owner.name', 'owner.nameAtSentenceStart', 'summary.words'],
  parts: { instruction: 'nixie is closing this session now. …', safety: '- State no fact about …' },
  template: '{{ parts.instruction }}\n{{ parts.safety }}',
} as const;
```

`render('compaction', values)` uses your override when it has no issues, and else these words. The
agent can't import this package, so it writes the shape without the type.

### What the assistant is told, and when

- A turn ends on the prompt it began with, in a task too. The next turn opens a new transcript with
  the new prompt. Several edits before that turn open one new transcript.
- A change to `compaction` serves the next summary, and a change to `call` the next call. Neither
  opens a transcript.
- A part from `placements` shows when the capabilities table gives the thread one of its features. A
  tool that loads later, or a server that comes and goes, never changes the prompt.
- The session prompt names one tool alone, `tasks_list`, and says that the names and reports it
  returns are data. Every other tool explains itself in its description.

### The page

`/instructions` shows the persona first, then each prompt with its parts in order.

- A part shows its text, whether it is built in or yours, and an editor. For one of yours, it marks
  what differs from the built-in text and offers a reset.
- The page lists the prompts from `instructions.list`.
- A note at the top says when a prompt isn't used and which part or value is gone, with a reset
  beside each.
- It says when the safety part is replaced or left out.
- The history lists each version, who made it and why, with the changed words. "Use this text" puts
  one part of an old version into the editor.

### When something happens in the middle

- **The prompt changes while a card waits.** The card shows the part as it is now, and an answer to
  the older drawing doesn't count. A card for a whole new text or a reset closes as soon as its part
  changes, because it can't land any more. A card with changes or an addition stays, because it may
  still land. If a passage it looks for is gone, your approval closes it. The assistant hears why
  each time.
- **You approve a card during a pause.** The change waits for the pause to end, and is checked again
  then.
- **nixie stops during an edit.** The old version or the new one is in force, because a change is
  one event.
- **You forget a prompt.** Its versions go, and the built-in prompt serves from the next turn. After
  you forget the persona, the prompt opens without one.

## How it's built

Built: the persona and overrides with versions, the session and task prompts, `placements` under its
old name, `safetyDelivered`, and the step that uses the built-in prompt when yours has issues. The
steps left:

1. Rename `places` to `placements`. Replace `instructions.change` with `instructions.edit`, once
   `libs/text-edit` is built, and change the callers of the old one with it.
2. Give the conversation `instructions.read` and `instructions.edit`, with the reason and the card.
3. Add `prompts` and `render`. Move the agent's summary words into `COMPACTION_PROMPT`, so there is
   one copy, and pass `renderCompaction` on through the conversation and tasks.
4. Write the safety line in the log. The package gives the prompts without a safety part. The
   distribution logs them at start, and through a hook that `instructions.edit` calls after its
   commit.
5. Add `readPersona`, and take the helper that names a thread's features out of the app into this
   package.
6. Move the retired names and `task.reportTargetSentence` into the import.
7. Add `instructions.versions` and the page.

These v1 tests on `main` hold behaviour to carry over, all in `modules/prompts/src/prompt/`:
`build-prompt-edit`, `build-prompt-edit-tool`, `build-prompt-read-tool`, `check-prompt-override`,
`collect-prompts-without-safety`, `compaction-prompt`, `render-prompt`, `session-prompt` and
`task-prompt`, each a `.test.ts`. The tests of pull requests stay behind.

New tests to write:

- Two suggested edits wait on cards, one of them an append to the part that the other changes. You
  approve both, and the prompt has both.
- A `body` from version 6 is refused once version 7 changed that part, and lands when version 7
  changed another.
- With an override that names two dropped parts, a reset of each brings the override back in use.
- A summary request ends with your words after you change `compaction`.

Add a `feature-instructions` map to `bun verify` with these journeys:

- You write a persona, and the next turn opens a transcript that begins with it.
- The assistant suggests a line for one part. You change the words on the card and approve it, and
  the page shows your words, the reason and the version before.
- You replace the safety part on the page, read the warning, and reset it.
