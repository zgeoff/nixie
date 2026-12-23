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
      due: timers.use<NotebookScope>({ onDue: (tx, due) => retireDueNote(tx, due) }),
      messages: threads.messages.use({}),
    },
  });
  // 'notebook.write', 'edit', 'edit-checklist', 'read', 'versions', 'list', 'find',
  // 'link', 'unlink', 'walk', 'list-broken-links', 'retire', 'restore', 'forget',
  // 'list-linking' and 'open-private'
}
```

An edit takes one of these shapes, which skills and instructions share through one helper package:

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

A date to retire is a timer under the key `retire/<noteID>`, with `copies` set to the note. A date
with no time means midnight at its start, in your zone. The timers service fires a time that passed
while nixie was off.

## Private notes

One function decides what a reader sees of a note: everything, that it is private, or nothing. The
assistant sees everything. You see all but the text, and open that with an operation that only you
hold:

```ts
// notebook.open-private
{ noteID: 'nte_4f2a', version: 2 }
// => { body, previousBody, openItems, ownerOpenedAtMs }, and appends 'notebook.private-opened'
// notebook.read then gives the assistant ownerOpenedAtMs
```

A card for a private note shows its private lines closed. You can approve without opening them:

```ts
describe: (input) => ({
  sentence: 'Write a private note',
  fields: [{ label: 'Text', value: input.body, isPrivate: true }], // NEW
}),
```

An activity row opens the same way, by a press on that one row:

```ts
capability.act('kernel.result', { actionID, showPrivate: true }); // NEW
```

- The words of a private line are in no activity summary and in no search of the activity page.
- With "Show private notes" off, lists and search give no sign that a private note exists. Its own
  address says only that the note is private.
- You can forget a private note without opening it.
- Only the notebook page marks a note as opened by you. Turning on the switch doesn't.
- A note whose text is damaged shows as one line that says so, with a way to forget it.

## Other features that read notes

The notebook exports read ports. The distribution wires them, so no feature names the notebook:

```ts
// For a code run's input files, and for the links that a recalled memory shows.
readText: kit.readPort((tx, noteID: string, asker: ActionOrigin) => Promise<NoteText | null>);
readLinksTo: kit.readPort((tx, targets: readonly SubjectRef[]) => Promise<readonly NoteLink[]>);

// The distribution gives either answer only to a caller that may read notes itself.
code({
  textFiles: {
    note: (tx, asker, id) =>
      asker.holds('notebook.read') ? notes.readText(tx.wired, id, asker) : null, // NEW
  },
});
```

- Each read runs in the asking action's transaction, so the action's sources name the note, and a
  forget of the note erases the copy in the result.
- `notebook.list-linking` gives you the notes that link to one subject, for the confirmation before
  a forget. It gives a private note with no title.

```ts
// The web module of the notebook.
describeForget: (subject) => { lines: readonly string[]; forget: readonly SubjectRef[] } | null, // NEW
```

## Prompt words

- The tool descriptions send short facts to memory and long or changing text to the notebook.
- When you forget a note, the notebook delivers a text to the conversation with `wake: false`. It
  names the short ID and never the title.

## Needs from the core

- **Kernel:** `isPrivate` on a line of a card, which keeps the words out of the kept summary.
- **Kernel:** `showPrivate` on `kernel.result`, for you alone.
- **Kernel:** whether the asking action's capability holds an operation.
- **Web client:** a hook where a feature adds lines to the confirmation before a forget.
- **Settings and time:** your zone, as your device has it now.

## Open choices

- **The limit of 250 notes.** It came from the time that search by meaning took to prepare at the
  start. The sketch keeps it as an option of the feature until v2's search is measured with 1,000
  long notes.
