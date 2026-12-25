# Skills

A skill is a folder of instructions that the assistant reads before a kind of work, such as how you
want an invoice laid out. You write some, the assistant writes others, and a feature can bring its
own. The assistant keeps skills without asking. You see each change it makes, with an undo.

One page shows every skill, with its files and its history. You change yours there.

## The whole feature in code

What is marked `NEW` isn't built. Skills owns it, unless the comment names another feature.

```ts
// The assistant, or a task
await act('skills.read', { name: 'invoice-format' });
// → { kind: 'skill', skill: 'invoice-format', version: '9c1f…', text, files: ['rates.md'] }
await act('skills.read', { name: 'invoice-format', path: 'rates.md' });

await act('skills.write', {
  name: 'seed-order',
  files: [{ path: 'SKILL.md', text: '---\nname: seed-order\ndescription: …\n---\n…' }],
}); // → { kind: 'applied', name: 'seed-order', version: '77ab…' }

await act('skills.edit', {
  name: 'invoice-format',
  version: '9c1f…', // the version it read
  changes: [{ find: 'net 30', replace: 'net 14' }], // NEW, beside body and append
});
await act('skills.retire', { name: 'seed-order' });
await act('skills.restore', { name: 'seed-order' }); // brings it back

// Yours alone. All are NEW.
await act('skills.open', { skillID: 'skl_4f2a', version: 3 }); // any skill, at any version
await act('skills.switch', { name: 'seed-order', isOn: false }); // for the conversation
await act('skills.notices', { limit: 50 }); // what your rules let through, for the timeline
```

## What changes from v1, and why

- **Your skills live in nixie, and a page replaces the repository.** v1 reads yours from files in a
  repository, and you change one by a commit. On the page you see what is in force and change it in
  one place.
- **A switch for each skill replaces v1's list,** which names in the repository the skills that the
  conversation gets. As in v1 with no list, your skills and the assistant's are on until you switch
  one off. A skill that a feature brings is off until you switch it on.
- **Retiring a skill and bringing it back are two tools.** v1 has one tool with a switch. This was
  asked for.
- **Related memories after a change come from [memory](memory.md),** so skills knows nothing of it.

Everything else stays as in v1. These behaviours are easy to miss:

- When the assistant changes a skill of yours, it writes its own under the same name. That one
  stands in for yours, which stays as you wrote it and comes back when the assistant's is retired.
  When you edit the assistant's skill, you write your own under the same name, and the assistant's
  still stands in front of it.
- The line in the conversation opens to all that differs from your version of the skill. Its Undo
  puts your version back, or removes a skill that only the assistant wrote.

- A task only reads skills, and one that names no skills gets none.
- The assistant may write the text of a skill that it retired again, which brings that skill back.
- The conversation opens with the list of skills, cut to 2% of the model's window. When the
  descriptions don't fit, it gives names alone.
- When a skill covers a tool, the first call of that tool shows the skill and doesn't run. It
  happens again after a compaction, in a task and inside a script. Reading the skill first counts.
- A skill's instructions and files reach the model marked as text from outside, and give no right to
  act. Its description keeps to one line of the list, and can't close the list.
- A rule that asks about `skills.write`, or denies it, covers an edit, a retirement and a restore
  too.

### What shouldn't come along

- **The tool that adds a published skill, with its report and its pull request.** Adding someone
  else's skill is adding one yourself. The page takes the folder and runs the same checks. This was
  asked for.
- **The setting for the room that the list gets.** 2% serves every model, and past that the names
  still show.
- **The repository, its lock file and the export back to it.** Nothing reads them once the page
  holds the skills.

## The detail a builder needs

### The module and its wiring

```ts
// modules/skills
export function skills(options: SkillsOptions) {
  const versions = createSkillVersions(); // @heynixie/versions
  const held = createHeldSkills(options.isOwner); // every skill, in memory

  const kit = defineFeature<SkillsTables>()({
    name: 'skills',
    subjects: {
      skill: { shortIDPrefix: 'skl', forget: 'plain' },
      switch: { shortIDPrefix: 'sks', forget: 'plain' },
    }, // NEW: switch
    migrations: [...versions.migrations],
  });
  // …operations

  return {
    feature,
    catalog, // the agent: the list of skills that opens a transcript
    makeGate, // NEW, in place of gate. The agent: shows a skill before the first use of a tool that the skill covers
    listShownItems, // the agent: which skills a result has shown
    pickNamed, // NEW. tasks: checks the names that a task is given
    readFolder, // NEW. code: every file of one skill, for a code run
  };
}
```

```ts
// The distribution
const readListed = async (wired: WiredRead, threadID: string) => // NEW
  threadID === CONVERSATION_THREAD_ID ? 'all' : tasked.readTaskSkills(wired, threadID); // tasks'

const skilling = skills({
  isOwner, // NEW, in place of assistantActorID. What anyone else writes is the assistant's
  renderOutsideText,
  readListed, // NEW, in place of conversationThreadID
  included: [screens.widgetSkill], // NEW. Skills that a feature brings, as { name, files }
});

agent.create({
  // NEW. The agent asks a gate with plain values, so skills reads the thread's list by itself,
  // through the host's reads
  gate: skilling.makeGate((work) => host.readPorts(work)),
  listShownItems: skilling.listShownItems,
  …
});
// NEW: wired, for the list of the thread. The agent asks a context source after the read that listed
// the sources has ended, so each ask takes a read of its own
host.readPorts((wired) => skilling.catalog(wired, query, signal));
createTasks({ pickSkills: skilling.pickNamed, … }); // NEW
code({ readSkill: skilling.readFolder, … }); // NEW

// Who may call what
'skills.read': ['you', 'conversation', 'tasks'],
'skills.write': ['you', 'conversation'], // a task only reads
'skills.edit': ['you', 'conversation'],
'skills.retire': ['you', 'conversation'],
'skills.restore': ['you', 'conversation'],
'skills.list': ['you'],
'skills.open': ['you'], // NEW, and the two below
'skills.switch': ['you'],
'skills.notices': ['you'],

// The starter rule
{ name: 'allow-skills', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'] }
```

### Which skill a name means

There are three layers: yours, the assistant's, and the ones that features bring.

- One skill is **in force** for a name: the assistant's active one, else yours. Everything that
  takes a name means that one.
- The caller decides where a change goes. The conversation writes in the assistant's layer. You
  write in yours, also when the assistant's skill is in force for the name. That one stays in front
  until it is retired.
- A skill that a feature brings has the feature's name in front, such as `screens:widgets`. It comes
  from code at each start, leaves no event, and goes when the feature goes. The check on names
  refuses a colon, so nobody can write under such a name, and it stays apart from a `widgets` of
  yours.

### Which skills a thread has

```ts
// NEW in SkillsOptions
readonly isOwner: (actor: Pick<Actor, 'id'>) => boolean; // an event names its actor by ID alone
readonly readListed: WiredReadPort<[threadID: string], 'all' | readonly string[] | null>;
readonly included: readonly { name: string; files: Readonly<Record<string, string>> }[];
```

`'all'` is every skill in force that is on. A list is those names alone. A task that names no skills
has an empty list. `null`, for a thread of any other feature, is none. `readFolder` and every
operation with a name ask this one port. The catalog and the gate ask it too, each through the reads
that the app hands them. An operation finds its thread with `findAskingThread(tx.action.cause)`.
When you ask yourself, there is no thread, and you have every skill in force.

- A name off the list is refused as `not-listed`, before a card shows.
- The list of a task holds names, so it follows a skill that the assistant changes while the task
  works.
- `pickNamed` takes the asking action and the names. It says that all of them are found, or gives
  the unknown ones beside those that the caller could have named. The assistant can give a task only
  a skill that is on.
- `readFolder` takes the action of the code run and one name. It gives every file, `SKILL.md` among
  them, and the skill to reference, which is `null` for one that a feature brings. For a name off
  the thread's list it gives `null`.
- A name on a task's list that is gone by the time it works shows in the catalog as missing, and the
  task is told to say so in its report.
- A switch covers every skill of the name. When the assistant's version starts to stand in for a
  skill you switched off, it is off too, and yours is still off if it comes back.

### Operations

```ts
// skills.edit: TextEdit is the shared one that the notebook page shows
{ name; version; path?: string } & TextEdit // no path: the instructions, without the header
// refuses: not-listed, stale { version }, unchanged, refused { problems }, and
{ kind: 'no-match'; change: number }
{ kind: 'many-matches'; change: number; count: number } // how many times it matched
{ kind: 'too-long' } // the edit passes 1,048,576 characters, the most that one file can hold

// skills.retire, skills.restore
{ name } // → { name, retired }

// skills.list → every skill in every layer, retired ones too
{ skills: {
    skillID: string | null; // null for one that a feature brings
    name; layer: 'yours' | 'assistant' | 'included';
    state: 'in-force' | 'stood-in-for' | 'retired';
    isOn: boolean; description; version; number: number | null;
    coveredTools: string[]; files: string[];
  }[] }

// skills.open
{ skillID: string; version?: number } | { name: string } // by name for an included one
// → what skills.list shows of it, and
{
  contents: { path: string; text: string }[];
  yours: { path: string; text: string }[] | null; // the skill of yours behind it, if any
  history: { changeID; kind; version: number; atMs: number; actorID: string }[]; // newest first
}

// skills.switch
{ name: string; isOn: boolean } // → { isOn }. Refuses not-found

// skills.notices → each write and edit by the assistant that no card asked about, newest first
{ changeID; actionID; skillID; name; atMs; version: string; number: number;
  isNew: boolean; // no skill had the name
  hasYours: boolean; // one of yours is behind it, so an undo puts yours back
  isInForce: boolean }[] // false once a later version stands, or the skill is retired

```

- **`skills.write`** keeps `files` as a list until after the checks, and refuses a path that comes
  twice. Today the last one wins and the other is lost.
- **`skills.retire`** from the assistant refuses a skill of yours, one that isn't in force, and one
  whose text you changed on its card. That last one ends when the assistant writes the skill anew
  under a retired name.
- **`skills.restore`** refuses the assistant when the last retirement was yours, and when an active
  skill has the name. For you it brings back any retired skill whose name no active skill of the
  same layer has.
- A write to a retired name of the assistant's brings the skill back with the new text, also when
  the text is the same. It gives one notice. A write of the text that is in force already is refused
  as `unchanged`.
- **Impact.** Every change stays inside nixie and closes an older card for the same skill. For your
  rules, a write and an edit are `undoable: false`: an undo brings your text back, and not what the
  assistant did by the new one meanwhile. A retirement and a restore are `undoable: true`.
- **Effects.** `skills.edit`, `skills.retire` and `skills.restore` each declare their own name and
  `skills.write`. A rule that asks or denies matches any effect of a call, so one on writing covers
  them all. A rule that allows has to name both effects of the call.
- A card for any of them waits 14 days.

### The card for an edit

The sentence and the labels say what happens to the text. You can change each box marked with
`edit`.

```text
Replace 1 passage in the instructions of the skill invoice-format
  Find                    net 30
  Replace it with         [ net 14 ]                         edit

Add to the end of rates.md in the skill invoice-format
  Text to add             [ Round to the nearest cent. ]     edit

Replace all the text of the instructions of the skill invoice-format
  New text                [ … ]                              edit
  Text it replaces        …
```

```ts
describe: async (input, tx) => ({
  sentence, // from which of changes, append and body is there
  fields,
  basis: input.version,
});
```

nixie checks the finished files, and refuses a hidden character in them, as in v1.

When the edit changes a skill of yours, the card adds that yours stays as you wrote it, behind the
assistant's.

### What is stored

| Event                                                     | Clear                                                                       | Sealed                         |
| --------------------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------ |
| `skills.skill-written`, `-edited`                         | the version, `isUserWorded`, `actionID`, `isAsked`, `isNew`                 | the name and every file's text |
| `skills.skill-retired`, `-restored`                       | the version, `actionID`                                                     |                                |
| `skills.switched` (NEW), on a new subject `skills.switch` | `isOn`, the IDs of the skills with the name, or the name of an included one |                                |

- `isUserWorded` is true when `tx.action.edits` isn't empty, so you changed the text on the card.
- `isNew` is true when no skill had the name before the write.
- `isAsked` is true when `tx.action.approvedBy` isn't null. `skills.notices` leaves those out,
  because you saw the words on the card.
- A switch holds no words, so a forget has nothing to erase in it. The commit that first writes a
  skill under an off name adds a `skills.switched` for the new record. The name of an included skill
  comes from the code.
- The four tables are those that `@heynixie/versions` makes: `skills_skill_items`, `_versions`,
  `_changes` and `_flags`. The switches and these clear fields are held in memory, as the skills
  are.
- A shown item names a skill by its ID and version number. An included one has neither, so its shown
  item is its name with a hyphen for the colon, and the start of its content hash:
  `skills:screens-widgets-9c1f02ab@1`.

### The page

- **`/skills`** lists every skill with its layer, its description and a switch. A skill that another
  stands in for says which. Retired ones are behind a filter.
- **`/skills/$skillID`** shows the files of any skill at any version. A skill of yours has an editor
  for each file, and saves them with one `skills.write`. On a skill of the assistant's, "Edit" opens
  its text and saves a skill of yours under the same name. The page says that the assistant's stays
  in front until you retire it. When the skill changed meanwhile, it keeps your text and offers the
  new version beside it.
- Its history marks the changed words in each file, against the version before or against yours. Its
  buttons retire the skill in force, bring back a retired one, and forget.
- An included skill opens without an editor.
- **"Add a skill"** takes a folder or pasted files. It shows every problem that the checks find, and
  asks before it replaces a skill of the same name.
- A forget goes through `kernel.forget`, takes every version of that one skill, and names the skill
  that then comes back.
- **In the conversation,** a line says "nixie saved a new version of the skill invoice-format,
  version 9c1f02ab41d0, under the rule “allow-skills”". It opens to all that differs from your
  version of the skill, file by file, which is every word when you have none of that name. "Undo
  puts back your version." or "Undo removes the skill." stands beside the Undo button, which calls
  `skills.retire`. Once a later version is in force, the line says so and offers no Undo. The rule
  comes from the record of the action, which `kernel.activity` returns with the rule it credits. As
  in v1, a change that you approved on a card gets no line.

### When something happens in the middle

- **The skill changes while a card waits.** The card closes, and the assistant hears that its
  version is old. A retirement closes it too.
- **You switch a skill off, or it is retired, in the middle of a turn.** The list in the transcript
  still names it until the next transcript opens. A read of it is refused as `not-listed`, and the
  gate no longer shows it.
- **You forget a skill.** Each result that showed its text is erased, and so are the refusals that
  named it. When the one behind it comes back, it is on or off as you left it.
- **The same write comes twice.** The second is refused as `unchanged`, or as `stale` when it named
  no version.

## How it's built

Built: read, write, edit with `body` or `append`, retire, restore, the checks, the list, the gate
for the conversation, and versions. The steps left:

1. Take `skills.write`, `skills.edit`, `skills.retire` and `skills.restore` away from tasks, in both
   apps.
2. Keep `files` a list, and take `isOwner`. Add the rest of `TextEdit` with the card, once
   `libs/text-edit` is built.
3. Record `isUserWorded` and add the two refusals that rest on whose words they are and who retired.
4. Take `readListed` in place of the conversation's thread, in the catalog and the operations, put
   `makeGate` in place of `gate`, and add `pickNamed`, `readFolder` and the missing names. The list
   of a task joins once tasks has `readTaskSkills`.
5. Add `included`, and opening an included skill by its `name` with `skills.open`, with the first
   feature that brings a skill, which is [wall screens](wall-screens.md).
6. Add `skills.open`, `skills.switch` and `skills.notices`.
7. Build the page and the line in the conversation.
8. Declare the effects, and let the import from v1 add `skills.write` to a rule that allows an edit
   or a retirement. A v1 rule on a retirement covers bringing a skill back too, so the import adds
   `skills.restore` to it.
9. Let the import bring every skill of yours. It leaves out one that v1's list for the conversation
   doesn't name, and it has to switch that skill off instead, so a task that names it keeps it. It
   also has to turn `devices:widgets` in a task's list into `screens:widgets`. When a skill of the
   assistant's has the same name as one of yours, yours comes in as a separate record beside it,
   because your write would change the assistant's.

These v1 tests on `main` hold behaviour to carry over:

- In `modules/skills/src/skill/`: `build-edited-files`, `build-skill-edit-tool`,
  `build-skill-read-tool`, `build-skill-retire-tool`, `build-skill-write-tool`,
  `pick-skill-retirement`, `read-covering-skills`, `read-task-skills`, `render-listed-skill-catalog`
  and `render-skill-catalog`, each a `.test.ts`
- `modules/tools/src/skill-gate/render-skill-shown-message.test.ts`
- `modules/definitions/src/skill/module-skills.test.ts` and `check-skill-files.test.ts` beside it
- `modules/definitions/src/written/collect-skill-file-changes.test.ts`
- `apps/server/e2e/runtime-job-skills.test.ts` and `runtime-skill-covered-tools.test.ts` beside it
- `apps/web/src/components/skill-notice.test.tsx`

Add a `feature-skills` map to `bun verify` with these journeys:

- The assistant writes a skill, then edits it. You open the line, read the words and undo it, and
  the skill is gone.
- You put a rule that asks on edits, change the replacement on the card and approve it. The
  assistant then can't retire the skill.
- A task made with one skill reads it, is refused another, and is shown the one that covers a tool
  before that tool first acts.
- The assistant edits a skill of yours. You press Undo on the line, and yours is in force again.
- You add a skill from a folder, switch it off, and the next transcript no longer lists it.
- The assistant edits a skill of yours that is off. You forget its version, and yours is still off.
