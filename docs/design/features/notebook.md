# Notebook

The notebook holds the notes and checklists that the assistant keeps for its work: research, plans
and lists that are too long for memory. You read them on a page and can forget any of them. The
assistant can mark a note private. A private note stays closed on the screen until you choose to
open it.

## Behaviours

| v1                                                                                                                                                                                           | v2      | Why                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Write a note with a title, Markdown text and tags                                                                                                                                            | kept    |                                                                                                                                    |
| Edit by up to 50 find-and-replace pairs in order, then an append. One failed pair changes nothing                                                                                            | kept    |                                                                                                                                    |
| An append alone needs no version. Every other edit names the version the assistant read                                                                                                      | kept    |                                                                                                                                    |
| Checklists: permanent item numbers, sections, checked items hidden by default, and a batch of changes that makes one version                                                                 | kept    |                                                                                                                                    |
| Find by words, by meaning or both, with a snippet around each match. Say when search by meaning isn't ready                                                                                  | kept    |                                                                                                                                    |
| Read a long note in parts, at a phrase, or at an older version                                                                                                                               | kept    |                                                                                                                                    |
| Link a note or a checklist item to a note, a memory, a moment or something said. Linking again replaces the reason                                                                           | kept    |                                                                                                                                    |
| Unlink, list broken links, and walk links up to 3 steps and 200 items of any kind, or fewer at the size limit, and say when it was cut                                                       | kept    |                                                                                                                                    |
| Retire a note, edit it while retired, and bring it back                                                                                                                                      | kept    |                                                                                                                                    |
| Retire a note on a date, once, also when the date passed while nixie was off                                                                                                                 | kept    |                                                                                                                                    |
| Forget a note                                                                                                                                                                                | changed | The assistant names the version it read, so it can't erase words it hasn't seen                                                    |
| The assistant hears once when you forget a note                                                                                                                                              | kept    |                                                                                                                                    |
| Private notes are left out of the page and its search until you turn on "Show private notes". Each then shows its title, tags, links and counts, and its text stays closed until you open it | kept    |                                                                                                                                    |
| The assistant sees when you last opened a private note                                                                                                                                       | kept    |                                                                                                                                    |
| Limits: 50,000 characters, 250 notes with the retired ones, link reasons of 200 characters                                                                                                   | changed | Text keeps 50,000, so the built limit of 20,000 rises, and notes keep 250. Reasons take 500 and tags 20 of 50 characters, as built |
| A note as an input file of a code run                                                                                                                                                        | kept    |                                                                                                                                    |
| "Repeated reasons" and "Orphans" on the check page                                                                                                                                           | dropped | You chose to leave out both housekeeping lists                                                                                     |
| Five types of link, each with its own targets. `related` needs a reason. A link to itself, or a loop of `part-of`, is refused                                                                | kept    |                                                                                                                                    |
| A checklist item takes 500 characters, its detail 2,000 and a section name 120                                                                                                               | kept    |                                                                                                                                    |
| The page lists 20 notes at a time, also oldest first or by tag, and shows a history with writer and size. Pictures from other sites never load                                               | kept    |                                                                                                                                    |
| Settings for the length of a note, the number of notes and the notice after a forget                                                                                                         | kept    | They become options of the feature                                                                                                 |

## Operations

```ts
export function notebook(options: NotebookOptions) {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: NOTEBOOK_MIGRATIONS,
    uses: {
      search: search.use(NOTE_TEXTS),
      messages: threads.messages.use({}),
    },
  });
  // 'notebook.write', 'edit', 'edit-checklist', 'read', 'versions', 'list', 'find',
  // 'link', 'unlink', 'walk', 'list-broken-links', 'retire', 'restore', 'forget',
  // 'list-linking' and 'open-private'. A worker, 'notebook.retire-due', retires by date
}
```

An edit takes one of these shapes. Skills and instructions share them, and `applyTextEdits`, through
the `libs/text-edit` package:

```ts
type TextEdit =
  | { body: string }
  | { changes: readonly { find: string; replace: string; all?: true }[]; append?: string }
  | { append: string };

// notebook.edit
{ noteID: 'nte_4f2a', version: 3, changes: [{ find: 'Tuesday', replace: 'Friday' }] }
// => { kind: 'edited', version: 4 }
// => { kind: 'refused', reason: 'no-match', change: 0 }, and nothing is written
```

A checklist lives in the same sealed version as the text, so a forget takes both:

```ts
interface ChecklistItem {
  readonly number: number; // from 1, never used again
  readonly text: string;
  readonly detail: string | null;
  readonly section: string | null;
  readonly isChecked: boolean;
}
```

The note's row holds its date to retire, and a worker with `runsWhileHeld: true` retires each note
that is due. A timer would wait until the end of a pause, and v1 retires during one. A date with no
time means midnight at its start, in the zone that `readZone` gives. A date that passed while nixie
was off counts at the next start, and a forget takes the date with the note's row.

## Private notes

One function decides what a reader sees of a note: everything, that it is private, or nothing. The
assistant sees everything. You see all but the text, and open that with an operation that only you
hold:

```ts
// notebook.open-private, a read with recordsUse: ['notebook.private-opened']
{ noteID: 'nte_4f2a', version: 2 }
// => { body, previousBody, openItems, ownerOpenedAtMs }
```

A card for a private note shows its private lines closed. You can approve without opening them:

```ts
describe: (input) => ({
  sentence: 'Write a private note.', // never the title
  fields: [
    { label: 'Title', value: input.title, isPrivate: true },
    { label: 'Text', value: input.body, isPrivate: true },
  ],
}),
content: ['title', 'body'],
```

An activity row opens the same way, by a press on that one row:

```ts
capability.act('kernel.result', { actionID, showPrivate: true }); // the kernel notes that you opened it

// notebook.read gives the assistant the later of the two openings
const openedAtMs = Math.max(ownPageAtMs ?? 0, (await tx.readPrivateOpenedAtMs(note)) ?? 0) || null;
```

- The words of a private line are in no activity summary and in no search of the activity page.
- With "Show private notes" off, lists and search give no sign that a private note exists. Its own
  address says only that the note is private.
- You can forget a private note without opening it.
- Opening a note's text on its page, on a card or in activity counts as opening it. Turning on the
  switch doesn't.
- A note whose text is damaged shows as one line that says so, with a way to forget it.

## Other features that read notes

The notebook exports read ports. The distribution wires them, so no feature names the notebook:

```ts
// For a code run's input files, and for the links that a recalled memory shows.
readText: kit.readPort(
  (tx, noteID: string) => Promise<{ files: readonly CodeFile[]; subject: SubjectRef } | null>,
);
readLinksTo: kit.readPort((tx, targets: readonly SubjectRef[]) => Promise<readonly NoteLink[]>);

// The code feature declares readSources. It copies a note in only for a caller that may read it.
code({
  readSources: [{ name: 'note', operation: 'notebook.read', read: notes.readText }],
});
```

- Each read runs in the asking action's transaction, so the action's sources name the note, and a
  forget of the note erases the copy in the result.
- A link to anything but a note names a record that exists and that the caller may read, by its
  short ID. nixie stores the record's own ID. An ID it can't find, or the ID of an action, is
  refused. Today any text is stored, so such a link leads nowhere, and the list before a forget
  misses it. Check the citations of memories, tasks and reminders for the same fault.
- `notebook.list-linking` gives you the notes that link to one subject, for the confirmation before
  a forget. It gives a private note with no title.

```ts
// The web module of the notebook. When you forget a memory that two notes link to:
// describeForget?: (subject: SubjectRef, read: ReadAct) => Promise<ForgetDescription | null>
describeForget: async (subject, read) => ({ // null when no note links to it
  lines: [{ sentence: '2 notes link to it, and stay:', items: ['Seed order', 'a private note'] }],
}),
// Forgetting a note runs the notebook's own operation, so the conversation hears of it.
forgets: (note) => ({ operation: 'notebook.forget', input: { noteID: note.id } }),
```

## Prompt words

- The tool descriptions send short facts to memory and long or changing text to the notebook.
- When you forget a note, the notebook delivers a text to the conversation with `wake: false`. It
  names the short ID and never the title. The forget and the message are one commit.

## Core designs it uses

- [Cards and answers](../../architecture/cards-and-answers.md): private lines, and when you opened
  them.
- [Actions](../../architecture/actions.md): `recordsUse`, and `holds` for a caller of a port.
- [Events and forgetting](../core/events-and-forgetting.md): what a forget of a note takes.
- [The web client](../core/web-client.md): `describeForget` and `forgets`.
- [Threads](../core/threads-and-triggers.md): the message after a forget.
- [Times and the user's zone](../../architecture/times.md): `readZone`.
- [Settings and versions](../../architecture/settings-and-versions.md) and
  [search](../../architecture/search.md): versions and search.

## Open choices

- **The limit of 250 notes.** It came from the time that search by meaning took to prepare at the
  start. The sketch keeps it as an option of the feature until v2's search is measured with 1,000
  long notes. In v1, 1,000 long notes took about 33 minutes to prepare. Measure v2 before you choose
  a number.
