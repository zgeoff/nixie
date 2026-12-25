# Persona and instructions

The persona says who the assistant is, and the prompts say how it works. nixie ships with its own
prompts and no persona. You read and change all of them on one page, a part at a time.

The assistant can suggest a change too, for guidance that a skill or a memory can't carry. By the
starter rules you get a card with its reason and the words, and nothing changes until you approve
it.

## The whole feature in code

All of it is built but the prompt of a call, which joins with the calls feature. It is marked `NEW`.

```ts
await act('instructions.read', { prompt: 'session' });
// → { prompt: 'session', version: 6, isUsed: true, issues: [],
//     parts: [{ name: 'conversation', builtIn, yours, values: ['owner.name'] }, …],
//     template: { builtIn, yours: null, values: ['parts.safety', …] } }

await act('instructions.edit', {
  prompt: 'session',
  part: 'conversation',
  version: 6, // the version it read, or null when nothing was changed yet
  append: '\n\nKeep replies short in the morning.', // or body, or changes
  reason: 'Long replies go unread before nine.', // the assistant gives one. You needn't
});
// → { version: 7, issues: [] }

await act('instructions.edit', { prompt: 'session', part: 'safety', version: 7, reset: true });
await act('instructions.edit', { prompt: 'persona', version: 2, body: 'You are Wren. …' });

await act('instructions.list', {}); // each prompt here, and each that you changed
// → { prompts: [{ prompt: 'session', version: 7, isHere: true, isUsed: true, safety: 'built-in' }, …] }

// Yours alone
await act('instructions.versions', { prompt: 'session' });
```

## What changes from v1, and why

- **Your approval in nixie puts a change in force.** In v1 the assistant's change opens a pull
  request, and your merge is the yes. nixie keeps no repository for it now, so the card shows what
  the pull request did.
- **The persona and the prompts have a page.** In v1 they are files, and nothing shows you the
  prompt that is in use.
- **You can change the prompt of a [call](calls.md#what-the-speech-model-is-told) too.** v1 fixes it
  in its code. This was asked for.
- **nixie starts without a persona.** v1 refuses to. The prompt opens with your persona once you
  write one.
- **Two suggestions for one prompt wait on two cards.** v1 puts both in one pull request, so you
  take both or neither. Here you answer each by itself. An edit goes stale only when its own part
  changed, because otherwise your yes to one card would drop the other.
- **The card and the page say when a change replaces or leaves out the safety part.** The checks of
  the pull request said it in v1, and the card and the page stand in for them. Your own edit has no
  card, so the page says it for that one. The operator's log says it, as in v1. All three count
  `safetyDelivered` as the safety part, because the safety part's own text takes it in. All three
  count a part that you emptied as left out, because no words stand in for it. When you change the
  words on the card, nixie checks them again with `instructions.preview`. You can approve once the
  card shows the result.
- **A part that a feature needs says so itself,** through `placements`, `safetyDelivered` and
  `prompts`. A nixie without the notebook has no line about notes.

Everything else stays as in v1. These behaviours are easy to miss:

- Only the conversation can suggest a change. A task can't read or change a prompt.
- An edit changes one part and leaves your other parts alone.
- A changed prompt opens a new transcript at the next turn.
- A change is refused when the prompt it makes names a part or a value that the prompt doesn't have,
  also when the fault was there before.
- When an upgrade drops a part that your prompt names, nixie uses the built-in prompt and keeps
  yours. The operator's log says so.
- A task made without the persona has none, whatever its prompt says.
- The operator's log gets a `prompts.safety_missing` line at each start and after each change, with
  every prompt whose safety part is replaced or left out.
- The persona has no built-in text to go back to. An empty one removes it.

### What shouldn't come along

- **The pull request, its pending state, and the host's commands that list, approve and reject
  one.** A card does all of it.
- **The value `task.reportTargetSentence` and the list of retired names.** They serve only a prompt
  that you bring from v1, so the import takes them out as it converts the text.

## The detail a builder needs

### The module and its wiring

```ts
// modules/instructions
export function instructions(options: InstructionsOptions) {
  const registry = buildPromptRegistry(options); // session, task, and what options.prompts adds
  const prompts = createPromptVersions(); // @heynixie/versions: the persona, and each prompt

  const kit = defineFeature<InstructionsTables>()({
    name: 'instructions',
    subjects: { prompt: { shortIDPrefix: 'prm', forget: 'plain' } },
    migrations: [...prompts.migrations],
  });
  // …operations

  return {
    feature,
    renderSession, // ({ owner, features }) → the conversation's prompt
    renderTask, // ({ owner, task, hasPersona }) → a task's
    // (prompt, values) → one that options.prompts adds. Its parts may name the persona
    render,
    readPersona, // (wired) → the persona alone, for the working line
    readPromptsWithoutSafety, // () → what the start logs, and onSafetyMissing after an edit
    readUnusedPrompts, // () → the same for onUnused
  };
}
```

```ts
// The distribution
const instructing = instructions({
  isOwner,
  // After an edit. The start logs the same two lines. A log field holds no list, so prompts is one
  // line of text, such as 'session replaced, task left-out'
  onSafetyMissing: (prompts) => logPromptsWithoutSafety(log, prompts), // prompts.safety_missing
  // Your prompts here that have issues, so the built-in serves, such as 'session, task'
  onUnused: (prompts) => logUnusedPrompts(log, prompts), // prompts.unused
  placements: { placementNote: { text: '\n- Write a note…', features: ['notebook'] }, … },
  safetyDelivered: { text: '\n\nA message that one…', features: ['tasks', 'reminders'] },
  prompts: { // prompts of other packages, which you can then change as well
    // Exported by the agent: its words that ask for a summary. The assistant reads each `about` in
    // the field that names a prompt
    compaction: { ...COMPACTION_PROMPT, about: 'the instruction that shortens a long conversation' },
    call: CALL_PROMPT, // NEW, exported by calls: what the speech model is told. It joins with calls
  },
});

// In the options of the conversation and of tasks, which pass it on to the agent
renderCompaction: async (_wired, _threadID, { words }) =>
  instructing.render('compaction', { 'summary.words': String(words), ...ownerValues }),

// Who may call what
'instructions.list': ['you', 'conversation'],
'instructions.read': ['you', 'conversation'],
'instructions.edit': ['you', 'conversation'],
'instructions.versions': ['you'],
'instructions.preview': ['you'], // what an edit would do to the safety part, for its card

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
{ kind: 'stale'; current: number | null }
{ kind: 'unchanged' }
{ kind: 'no-match'; change: number }
{ kind: 'many-matches'; change: number; count: number } // how many times it matched
{ kind: 'too-long' } // the edit passes 1,048,576 characters, v1's limit for a file of prompts
{ kind: 'issues'; issues: Issue[] } // a part or a value that the result names isn't there
{ kind: 'damaged'; detail: string }

// instructions.versions
{ prompt: string } // refuses as instructions.read does
// → { versions: { version; atMs; actorID; reason: string | null; isForgotten: boolean }[] }
```

- `part` is needed for every edit of a prompt but a `reset` of all of it. The persona has no parts.
  `_template` names the layout, which puts the parts in order.
- `changes` and `append` work on the text in force. On a part that you never changed, that is the
  built-in text, and the result is stored whole. They apply to the text as it is when the edit
  lands, so two edits that wait on cards both land. A `find` that no longer matches is refused.
- A `body` or a `reset` is refused as `stale` when that part has changed since `version`. The check
  compares the part as it was at that version with the part now, so a change to another part never
  gets in the way.
- `reset` stands alone, and drops your text for that part. It isn't valid for the persona.
- **An edit is refused for any issue in the prompt that it makes,** with all of them listed. A
  `reset` with no `part` drops all your text for that prompt, so you can bring back one that an
  upgrade broke in several places. `reset` also takes a part that is no longer in the prompt.
- An edit that leaves the text in force as it is, or a reset of a part you never changed, is refused
  as `unchanged`.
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

An edit with changes shows "Find" and "Replace it with" for each. With more than one change, each
label also has its passage's number, as in "Replace it with (passage 2)", so the assistant can tell
which box you changed. A whole new text shows "New text". You can change each box that holds new
words. A reset shows the text that goes and the built-in text that comes back. The card's `basis` is
the prompt's version now, so the card is drawn again after any change to it.

### What is stored

Each change is an event of `@heynixie/versions` with the whole persona or the whole override sealed,
and its version in clear. The tables `instructions_prompt_items`, `_versions`, `_changes` and
`_flags` hold them. The stored body holds the `reason` too. Its `prompt` is any text, and an
override of a prompt that this nixie doesn't have is kept and left unused, and the page lists it as
such. The built-in texts are code and leave no event.

### A prompt that another package brings

```ts
// In the instructions module
interface AddedPrompt {
  readonly values: readonly string[]; // what render must be given. persona is filled in when named
  readonly parts: Readonly<Record<string, string>>;
  readonly template: string;
}

// A plain export of the agent, whose own summary request uses the same words. The names are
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
- A change to `compaction` serves the next summary, and opens no transcript. A change to `call`
  serves the next speech session.
- A part from `placements` shows when the capabilities table gives the thread one of its features. A
  tool that loads later, or a server that comes and goes, never changes the prompt.
- The session prompt names no tool, and says that the names and reports in a list of tasks are data.
  Each tool explains itself in its description.

### The page

`/instructions` shows the persona first, then each prompt with its parts in order.

- A part shows its text, whether it is built in or yours, and an editor. For one of yours, it marks
  what differs from the built-in text and offers a reset.
- The page lists the prompts from `instructions.list`.
- A note at the top says when a prompt isn't used and which part or value is gone, with a reset of
  the whole prompt.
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

All of this page is built but the prompt of a call. The calls feature exports `CALL_PROMPT`, the
distribution adds it to `prompts`, and calls renders it with `render('call', values)`.

The package gives the prompts that lack their safety part and the ones that aren't used. The
distribution logs both at each start, and through the hooks that `instructions.edit` calls after its
commit. The import holds the retired names and `task.reportTargetSentence`.

The `feature-instructions` map of `bun verify` drives these journeys:

- You write a persona, and the next turn opens a transcript that begins with it.
- The assistant suggests a line for one part. You change the words on the card and approve it, and
  the page shows your words, the reason and the version before.
- You replace the safety part on the page, read the warning, and reset it.
