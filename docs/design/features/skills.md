# Skills

A skill is a folder of instructions that the assistant reads before a kind of work, such as how you
want an invoice laid out. You write some, the assistant writes others, and a feature can bring its
own. The assistant keeps skills without asking. You see each change it makes, with an undo.

One page shows every skill, with its files and its history. You change any of them there.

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
await act('skills.restore', { name: 'seed-order' }); // NEW. Today it is skills.retire with a flag

// Your page also uses these. All are NEW.
await act('skills.open', { skillID: 'skl_4f2a', version: 3 }); // any skill, at any version
await act('skills.switch', { name: 'seed-order', isOn: false }); // for the conversation
await act('skills.notices', { limit: 50 }); // what others changed, for the lines in the timeline
await act('skills.undo', { changeID });
```

```ts
// modules/skills
export function skills(options: SkillsOptions) {
  const versions = createSkillVersions(); // @heynixie/versions, with undo: true (NEW)
  const held = createHeldSkills(options.assistantActorID); // every skill, in memory

  const kit = defineFeature<SkillsTables>()({
    name: 'skills',
    subjects: { skill: { shortIDPrefix: 'skl' } },
    migrations: [...versions.migrations],
  });
  // …operations

  return {
    feature,
    catalog, // the agent: the list of skills that opens a transcript
    gate, // the agent: shows a skill before the first use of a tool that the skill covers
    listShownItems, // the agent: which skills a result has shown
    pickNamed, // NEW. tasks: checks the names that a task is given
    readFolder, // NEW. code: every file of one skill, for a code run
  };
}
```

```ts
// The distribution
const skilling = skills({
  assistantActorID,
  renderOutsideText,
  readListed: async (wired, threadID) => // NEW, in place of conversationThreadID
    threadID === CONVERSATION_THREAD_ID ? 'on' : tasked.readTaskSkills(wired, threadID),
  included: [screens.widgetSkill], // NEW. Skills that a feature brings, as { name, files }
});

agent.create({ gate: skilling.gate, listShownItems: skilling.listShownItems, … });
createTasks({ pickSkills: skilling.pickNamed, … }); // tasked.readTaskSkills is NEW, tasks'
code({ readSkill: skilling.readFolder, … });

// Who may call what
'skills.read': ['conversation', 'tasks'],
'skills.write': ['you', 'conversation', 'tasks'],
'skills.edit': ['conversation', 'tasks'],
'skills.retire': ['you', 'conversation', 'tasks'],
'skills.restore': ['conversation', 'tasks'], // NEW
'skills.list': ['you'],
'skills.open': ['you'], // NEW, and the three below
'skills.switch': ['you'],
'skills.notices': ['you'],
'skills.undo': ['you'],

// The starter rule. It gains skills.restore.
{ name: 'allow-skills', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['skills.write', 'skills.edit', 'skills.retire', 'skills.restore'] }
```

## What changes from v1, and why

- **Your skills live in nixie, and a page replaces the repository.** v1 reads yours from files in a
  repository, and you change one by a commit. On the page you see what is in force and change it in
  one place.
- **A switch for each skill replaces v1's list,** which names in the repository the skills that the
  conversation gets.
- **The card for an edit says what the edit does to the text.** Today one box holds the new text,
  and you can't tell whether it replaces the instructions or goes at the end.
- **Undo takes back one change, and a second button does what v1's undo did.** That one puts your
  skill back, or removes a skill that only the assistant wrote. Undo alone keeps the good versions
  before a bad edit.
- **`skills.restore` is a tool of its own.** A retirement and its reverse need different words on a
  card, and a flag that turns a tool around is easy to get wrong.
- **Related memories after a change come from [memory](memory.md),** so skills knows nothing of it.

Everything else stays as in v1. These behaviours are easy to miss:

- When the assistant changes a skill of yours, it writes its own under the same name. That one
  stands in for yours, which stays as you wrote it and comes back when the assistant's is retired.
- The conversation opens with the list of skills, cut to 2% of the model's window. When the
  descriptions don't fit, it gives names alone.
- When a skill covers a tool, the first call of that tool shows the skill and doesn't run. It
  happens again after a compaction, in a task and inside a script. Reading the skill first counts.
- What a skill says reaches the model marked as text from outside, and gives no right to act.
- A rule that asks about `skills.write`, or denies it, covers an edit, a retirement and a restore
  too.

### What shouldn't come along

- **The tool that adds a published skill, with its report and its pull request.** Adding someone
  else's skill is adding one yourself. The page takes the folder and runs the same checks.
- **The setting for the room that the list gets.** 2% serves every model, and past that the names
  still show.
- **The repository, its lock file and the export back to it.** Nothing reads them once the page
  holds the skills.

## Choices only you can make

1. **Should a new skill be on for the conversation by itself?** My pick is yes, for yours, the
   assistant's and the ones that a feature brings. A skill costs one line in the list until the
   assistant reads it. The other way is to turn on each skill that comes with a feature, as in v1.
   Until you do, the assistant uses that feature's tools without their instructions.
2. **Should a task that names no skills get the same ones as the conversation?** My pick is yes. The
   other way is v1's, where the assistant has to remember to pass each one. A task still gets fewer
   when it is made with a list.
3. **When you change a skill that the assistant wrote, should it stay one skill?** My pick is yes,
   with one history. In v1 you would add your own under the same name, and the assistant's would
   still stand in front of it.

## The detail a builder needs

### Which skill a name means

There are three layers: yours, the assistant's, and the ones that features bring.

- One skill is **in force** for a name: the assistant's active one, else yours. Everything that
  takes a name means that one.
- The caller decides where a change goes. The conversation and tasks write in the assistant's layer.
  You change the skill in force where it is, in either layer. A name that has none makes a new one
  of yours.
- A skill that a feature brings has the feature's name in front, such as `screens:widgets`. It comes
  from code at each start, leaves no event, and goes when the feature goes. The check on names
  refuses a colon, so nobody can write under such a name, and it stays apart from a `widgets` of
  yours.

### Which skills a thread has

```ts
// NEW in SkillsOptions
readonly readListed: WiredReadPort<[threadID: string], 'on' | readonly string[] | null>;
readonly included: readonly { name: string; files: Readonly<Record<string, string>> }[];
```

`'on'` is every skill in force that you haven't switched off. A list is those names alone. `null`,
for a thread of any other feature, is none. The catalog, the gate, `readFolder` and every operation
with a name ask this one port. An operation finds its thread with
`findAskingThread(tx.action.cause)`.

- A name off the list is refused as `not-listed`, before a card shows. A task may still write a
  skill under a name that no skill has.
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
- A switch belongs to the name. When the assistant's version stands in for a skill you switched off,
  it is off too.

### Operations

```ts
// skills.edit: TextEdit is the shared one that the notebook page shows
{ name; version; path?: string } & TextEdit // no path: the instructions, without the header
// refuses: not-listed, stale { version }, unchanged, refused { problems }, and
{ kind: 'no-match' | 'many-matches'; change: number }

// skills.retire and skills.restore
{ name } // → { kind: 'retired' | 'restored', name }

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
  contents: { path: string; text: string | null }[]; // null once that version is forgotten
  before: { path: string; text: string | null }[]; // the version before, for the marked changes
  history: { changeID; kind; version: number; atMs: number; actorID: string }[]; // newest first
}

// skills.switch
{ name: string; isOn: boolean } // → { isOn }. Refuses not-found

// skills.notices → each change that you didn't make yourself, newest first
{ changeID; skillID; name; atMs; kind: 'written' | 'edited' | 'retired' | 'restored';
  number: number; isNew: boolean; undo: 'available' | 'undone' | 'changed-since' }[]

// skills.undo
{ changeID: string } // → { state: 'in-force' | 'retired' }
// refuses: not-found, changed-since, version-forgotten
```

- **`skills.write`** keeps `files` as a list until after the checks, and refuses a path that comes
  twice. Today the last one wins and the other is lost. Its card names each file that the new set
  leaves out.
- **`skills.retire`** from the assistant refuses a skill of yours, one that isn't in force, and one
  whose words are yours. They are yours once you write a version of it, or change the text on its
  card, until the skill is next retired.
- **`skills.restore`** refuses when the last retirement was yours, an undo included, and when a
  skill of yours has the name.
- **`skills.undo`** of a new skill retires it, of an edit puts back the version before, and of a
  retirement brings the skill back. It takes only the latest change. The page's "Bring back" is the
  undo of the retirement.
- **Impact.** Every change stays inside nixie and closes an older card for the same skill. For your
  rules, a write and an edit are `undoable: false`: `skills.undo` brings the text back, and not what
  the assistant did by it meanwhile. A retirement and a restore are `undoable: true`.
- **Effects.** `skills.edit`, `skills.retire` and `skills.restore` each declare their own name and
  `skills.write`. A rule that asks or denies matches any effect of a call, so one on writing covers
  them all. A rule that allows has to name both.
- A card for any of them waits 14 days, and `skills.restore` joins that list.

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

When the edit changes a skill of yours, the card adds that yours stays as you wrote it, behind the
assistant's.

### What is stored

| Event                                                                  | Clear                       | Sealed                         |
| ---------------------------------------------------------------------- | --------------------------- | ------------------------------ |
| `skills.skill-written`, `-edited`                                      | the version, `isUserWorded` | the name and every file's text |
| `skills.skill-retired`, `-restored`                                    | the version                 |                                |
| `skills.switched` (NEW), which references each skill that has the name | `isOn`                      | the name                       |

- `isUserWorded` is true when the actor is you, or `tx.action.edits` isn't empty.
- The four tables are those that `@heynixie/versions` makes: `skills_skill_items`, `_versions`,
  `_changes` and `_flags`. The switches are held in memory, as the skills are.
- A shown item names a skill by its ID and version number. An included one has neither, so its shown
  item is its name with a hyphen for the colon, and the start of its content hash:
  `skills:screens-widgets-9c1f02ab@1`.

### The page

- **`/skills`** lists every skill with its layer, its description and a switch. A skill that another
  stands in for says which. Retired ones are behind a filter.
- **`/skills/$skillID`** shows the files of any skill at any version. The skill in force has an
  editor for each file, and saves them with one `skills.write`. When the skill changed meanwhile, it
  keeps your text and offers the new version beside it.
- Its history marks the changed words in each file. Its buttons retire the skill in force, bring
  back a retired one, and forget. To edit a skill of yours that the assistant's stands in for,
  retire the assistant's first.
- An included skill opens without an editor.
- **"Add a skill"** takes a folder or pasted files. It shows every problem that the checks find, and
  asks before it replaces a skill of the same name.
- A forget goes through `kernel.forget`, takes every version of that one skill, and names the skill
  that then comes back.
- **In the conversation,** a line says "nixie saved a new version of the skill invoice-format,
  version 9c1f02ab41d0, under your rule allow-skills". It opens to the changed words in each file,
  with Undo and "Put yours back", or "Remove the skill" when you have none of that name. That second
  button is `skills.retire`. Once a later version is in force, the line says so and offers neither.

### When something happens in the middle

- **The skill changes while a card waits.** The card closes, and the assistant hears that its
  version is old. A retirement closes it too.
- **You switch a skill off, or it is retired, in the middle of a turn.** The list in the transcript
  still names it until the next transcript opens. A read of it is refused as `not-listed`, and the
  gate no longer shows it.
- **You forget a skill.** Each result that showed its text is erased, and so are the refusals that
  named it. A switch for that name goes too.
- **The same write comes twice.** The second is refused as `unchanged`, or as `stale` when it named
  no version.

## How it's built

Built: read, write, edit with `body` or `append`, retire, the checks, the list, the gate for the
conversation, and versions. The steps left:

1. Split `skills.restore` off, keep `files` a list, and add the rest of `TextEdit` with the card.
2. Record `isUserWorded` and add the two refusals that rest on whose words they are and who retired.
3. Take `readListed` in place of the conversation's thread, in the catalog, the operations and the
   gate. The gate has no way to read today, so this waits for the agent to give it one. Then add
   `pickNamed`, `readFolder` and the missing names.
4. Add `included` with the first feature that brings a skill.
5. Turn on undo, let you change the skill in force, and add `skills.open`, `skills.switch`,
   `skills.notices` and `skills.undo`.
6. Build the page and the line in the conversation.
7. Declare the effects, and let the import from v1 turn a rule on `skill.retire` into one for a
   retirement and a restore, and add `skills.write` to a rule that allows any of the other three.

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

- The assistant writes a skill, then edits it. You open the line, read the changed words and undo
  the edit, and the first version is in force.
- You put a rule that asks on edits, change the replacement on the card and approve it. The
  assistant then can't retire the skill.
- A task made with one skill reads it, is refused another, and is shown the one that covers a tool
  before that tool first acts.
- You add a skill from a folder, switch it off, and the next transcript no longer lists it.
