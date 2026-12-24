# Skills

A skill is a folder of instructions that the assistant reads before a kind of work, such as how to
format an invoice. You write some, the assistant writes others, and some come with a feature. You
see and edit all of them on one page.

## Behaviours

| v1                                                                                                                                                                                                | v2      | Why                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------- |
| The conversation opens with a list of skills, cut to 2% of the model's window, and then names alone                                                                                               | kept    |                                                                |
| Read a skill or one of its files, marked as text from outside                                                                                                                                     | kept    |                                                                |
| Write a whole skill, or edit one file by find and replace, a new body or an append, against the version read                                                                                      | kept    |                                                                |
| Check every write: the header, hidden characters, paths, 1 MiB a file and 10 MiB in all, and 24,000 characters for a skill that covers tools                                                      | kept    |                                                                |
| Refuse two files at one path, and a write that changes nothing                                                                                                                                    | kept    |                                                                |
| Before the first use of a tool that a skill covers, the assistant is shown the skill, and again after a compaction                                                                                | kept    |                                                                |
| A task reads the skills it was given, and is told which are gone. The first-use check runs there too                                                                                              | kept    |                                                                |
| Give a code run up to 10 skills as read-only files                                                                                                                                                | kept    |                                                                |
| Retire a skill the assistant wrote, and restore it while the name is free                                                                                                                         | kept    |                                                                |
| The assistant can't retire a skill whose words you changed, nor restore one that you undid                                                                                                        | kept    |                                                                |
| An assistant's skill stands in for your skill of the same name, and the assistant can't retire it while it does                                                                                   | kept    |                                                                |
| A line in the conversation when a skill is saved, with the changes and an undo                                                                                                                    | kept    |                                                                |
| Related memories after a skill is written                                                                                                                                                         | changed | The [memory](memory.md) sketch covers it                       |
| A feature brings its own read-only skill under the feature's name, such as `devices:widgets`. It is off until you turn it on, stays apart from your own `widgets`, and goes when the feature goes | kept    |                                                                |
| Your skills are files in a repository, which also lists the ones the conversation gets                                                                                                            | changed | The page replaces the repository, with a switch for each skill |
| Add a published skill by a tool and a pull request                                                                                                                                                | dropped | You add one on the page, as you would add your own             |
| A setting for the room that the list gets                                                                                                                                                         | dropped | You agreed to a fixed 2%                                       |
| A retirement that you approve after a later write is refused                                                                                                                                      | kept    |                                                                |

## Operations

```ts
// skills.edit, with the shared TextEdit of the notebook sketch
{ name: 'invoice-format', version: '9c1f', changes: [{ find: 'net 30', replace: 'net 14' }] }
// => { kind: 'applied', name: 'invoice-format', version: '41d0' }

// Your page also calls skills.write, skills.edit, skills.retire and skills.restore. It has two more:
// skills.versions { name, layer } => each version with its time, writer and files
// skills.undo { name, version } => puts back the version before, or refuses 'changed-since'
```

A write keeps `files` as a list until after the checks, so a repeated path is refused.

Each version records who chose its words. You chose them when you wrote the version, or changed the
text on the card before approving it:

```ts
const isUserWorded = isUser(tx.action.actor) || tx.action.edits.length > 0;
await skills.write(tx, body, { clear: { isUserWorded } });
```

- `skills.retire` from the assistant refuses when you chose the words of the current version.
- `skills.restore` from the assistant refuses a skill that you undid or retired.
- The card of an edit closes when the skill changes, and the assistant hears why.
- Give `skills.retire` `undoable: true`, because `skills.restore` brings the skill back. The code
  still has `undoable: false`.

## Who sees which skills

Skills take one function that says which skills a thread has. The catalog, the first-use check and
`skills.read` all ask it:

```ts
export interface SkillsOptions {
  readonly readListed: (threadID: string) => Promise<'all' | readonly string[] | null>;
  readonly included: readonly IncludedSkill[]; // skills that come with a feature
  // …existing fields
}

interface IncludedSkill {
  readonly name: string; // 'devices:widgets'
  readonly files: Readonly<Record<string, string>>;
}
```

The distribution answers the skills you left on for the conversation, which is all of yours and the
assistant's until you switch one off, the names a task was given for a task's thread, and null for
any other. A name on a task's list that no longer resolves shows in the catalog as missing, so the
task can report it.

Included skills are a third layer that nobody can edit or retire. They come from the distribution's
code at each start and leave no events. A write under such a name is refused.

## Skills in a code run

```ts
// The port that the code feature declares, as notes and fetched pages use it too.
code({
  readSources: [{ name: 'skill', operation: 'skills.read', read: skillReads.readFolder }],
});
```

The run gets each skill read-only at `skills/<name>/`. A name that isn't on the caller's own list is
refused by name, before a sandbox opens.

## The skills page

- The page lists every skill with its layer, its state and its description. A skill that another
  stands in for says so.
- Opening one shows its files, an editor for each, and its history with the changes word by word.
- "Add a skill" takes a folder or pasted files, runs the same checks as any write, and asks before
  it replaces a skill of the same name.
- A change on the page lands in your layer.

## Core designs it uses

- [Cards and answers](../../architecture/cards-and-answers.md): `tx.action.edits`.
- [Actions](../../architecture/actions.md): `holds` for a caller of a port.
- The `tool-surface` design: the `gate` before a tool's first use, in a script too.
- [The agent](../core/agent.md): the catalog as a context source, and `changed` for related
  memories.
- [Settings and versions](../../architecture/settings-and-versions.md): versions.

## Open choices

- **Editing the assistant's skill on the page.** The edit makes a version in your layer, and the
  assistant's skill then retires, so one skill is in force and both histories stay.
