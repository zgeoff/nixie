# Notebook

## What you get

The assistant keeps a notebook of its own, for thinking that is too long for memory: diaries, plans,
reference pages and checklists. It writes and links notes without asking, and finds them again by
words or by meaning. Notes never come up by themselves.

You can read the notebook and forget any note in it. When the assistant marks a note private, you
see nothing of it until you turn on "Show private", and its text stays folded until you press
"Open".

## The whole feature in code

```ts
// The assistant writes a note, then changes one word of it.
await act('notebook.write', { title: 'Greenhouse', body: 'Sow on Tuesday.', tags: ['garden'] });
// => { kind: 'written', noteID, shortID: 'nte_4f2a', version: 1 }

await act('notebook.edit', {
  noteID,
  version: 1,
  changes: [{ find: 'Tuesday', replace: 'Friday' }],
});
// => { kind: 'edited', version: 2 }

// The model writes nte_4f2a and mem_7k2p.
await act('notebook.link', { fromNoteID: noteID, to: memory, type: 'cites' });

// modules/notebook
export function notebook(options: NotebookOptions) {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: [...notes.migrations, ...NOTEBOOK_MIGRATIONS],
    uses: {
      search: search.use(NOTE_TEXTS), // NEW here: notes are found by meaning
      messages: threads.messages.use({ forgotten }), // NEW: tells the assistant what you forgot
    },
  });

  const feature = kit.feature({
    about: 'write, link, find and retire notes in the notebook.',
    operations: {
      'notebook.write': …, 'notebook.edit': …, 'notebook.read': …, 'notebook.list': …,
      'notebook.find': …, 'notebook.versions': …, 'notebook.link': …, 'notebook.retire': …,
      'notebook.forget': …,
      // NEW, notebook
      'notebook.edit-checklist': …, 'notebook.unlink': …, 'notebook.restore': …,
      'notebook.walk': …, 'notebook.list-broken-links': …,
      'notebook.open-private': …, // your "Open" button
      'notebook.list-linking': …, // the notes that link to what you are about to forget
    },
    projections: [notes, links],
    workers: [retireDue], // NEW, notebook
  });

  // The two ports are NEW. Today notebook() returns the feature alone.
  return { feature, readLinksTo, readText };
}
```

## What changes from v1, and why

- **The assistant asks you before it forgets a note.** A forget is the one everyday change to the
  notebook that nothing can bring back. Retiring still never asks.
- **A link points at something nixie still has.** nixie refuses an ID that it never gave out, and a
  record you have forgotten.
- **An addition: a link can point at any record** that the assistant can name, such as a reminder or
  a task, beside a note, a memory, a moment and a message.
- **A card that can no longer succeed closes.** When a new link makes another waiting link
  impossible, nixie withdraws the second card. The other waiting cards about the two notes close
  with it, and the assistant can ask again.
- **A card for adding text to the end of a note closes when the note changes.** In v1 it stayed
  open. The assistant asks again, and an addition without a card still goes through.
- **The history of a note lists its versions without opening them.** Reading one version opens that
  version alone.
- **One damaged note never hides the others.** It shows in the list as damaged, and you can still
  forget it.

Everything else stays as in v1. These are easy to miss, and most differ from what v2 does today:

- You can reach a private note. v2 answers `not-found` to you everywhere.
- A note is private as a whole, with every version it has. v2 keeps the mark on each version.
- The assistant can edit a retired note, and the note stays retired. v2 refuses the edit.
- An edit that only adds to the end needs no version, so it never fails because the note changed.
- Linking the same two ends again with the same type replaces the reason. v2 refuses the second
  link.
- A link can start from one item of a checklist.
- A note that you restored never retires again for its old date.
- The assistant can retire a note on a date alone, `retireOn`, which means the first moment of that
  day in your time zone.
- A search can match by words, by meaning or by both, and each result has its score.
- `supersedes` and `disputes` point only at a note or a memory, and `part-of` only at a note.
- The history of a note also gives the model and the length of each version.
- The page shows when the assistant last read a note, and when you last opened a private one.
- The limits are v1's: 250 notes with the retired ones counted, a text of 50,000 characters, 10 tags
  of 40, and a reason of 200. v2 has no limit, 20,000, 20 of 50, and 500 today.

### What shouldn't come along

- **The lists of orphan notes and of repeated reasons.** Neither names something to fix. A note
  without links is fine, and so are two links with one reason. The setting for how often a reason
  must repeat goes with them. The "Check" page keeps its list of broken links.

## How the app wires it

```ts
const notes = notebook({
  isOwner, // in place of assistantActorID. Private means private from you
  threadID: CONVERSATION_THREAD_ID, // NEW: who hears that you forgot a note
  ownerName, // NEW: your name, for that line
  tellsForgets: true, // NEW: false says nothing
  describeRecord, // NEW: the app's words for another feature's record. Memory takes the same port
  readThreadModel: running.readThreadModel, // the model that wrote a version, for the history
  readZone, // NEW: your time zone, for a note that retires on a date
  mayBeDisputed: ['memory.item'], // NEW: what 'supersedes' and 'disputes' take beside a note
  maxNotes: 250, // NEW
  noteChars: 50_000, // NEW as an option
});

memory({ readLinksTo: notes.readLinksTo }); // NEW: a recalled fact shows the notes that link to it
code({ notes: { subjectType: 'notebook.note', read: notes.readText } }); // NEW: a note as an input file

// The other notebook tools wait for a search.
const startsLoaded = ['notebook.edit', 'notebook.find', 'notebook.read', 'notebook.write'];
({ surfaces: [createToolSurface({ startsLoaded }), execute.surface] });

// Who may call what
const threads = ['conversation', 'tasks'];
({
  'notebook.read': ['you', ...threads], // the same for list, find, versions and list-broken-links
  'notebook.forget': ['you', ...threads],
  'notebook.write': threads, // the same for every other change, and for walk
  'notebook.open-private': ['you'], // the same for list-linking
});
```

No starter rule names the notebook. `allow-reads` covers its reads, and `allow-undoable-changes`
covers every change but a forget. So the assistant's own forget asks you.

## Operations

"You" sees private notes only with `showPrivate: true`, which `list`, `find`, `read`, `versions` and
`list-broken-links` take. Without it, private notes and the links to and from them are left out of
every list and count, so an ordinary note never shows that a private one links to it. Any other
caller always sees everything, and nixie ignores the field.

| Operation                     | Input                                                                         | Gives back                                                                                         | Refuses, in this order                                                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `notebook.write`              | `title`, `body` or `checklist`, `tags`, `isPrivate`, `retireAt` or `retireOn` | `noteID`, `shortID`, `version`                                                                     | `too-long`, `full`                                                                                                                         |
| `notebook.edit`               | `noteID`, `version`, a text edit, any of the fields above                     | `version`, `isPrivate`                                                                             | `damaged`, `unchanged`, `body-and-changes`, `version-required`, `stale`, `is-checklist`, `no-match`, `many-matches`, `too-long`, `retired` |
| `notebook.edit-checklist`     | `noteID`, `version`, `changes`                                                | `version`, `isPrivate`, and `added`, the numbers of the new items                                  | `damaged`, `stale`, `not-checklist`, `no-item`, `unchanged`, `too-long`                                                                    |
| `notebook.read`               | `noteID`, `version`, `part` or `find`, `includeChecked`                       | the note, one part of its text, and its links                                                      | `no-version`, `no-match`, `no-part`                                                                                                        |
| `notebook.versions`           | `noteID`, `after`                                                             | 50 a page, newest first: number, time, writer, model and length                                    |                                                                                                                                            |
| `notebook.list`               | `tags`, `order`, `include`, `after`                                           | 20 a page, by last edit. `order` is `newest` or `oldest`                                           |                                                                                                                                            |
| `notebook.find`               | `query`, `by`, `tags`, `include`, `after`                                     | 20 a page, best first, each with its score and the passage that matched, and how it was searched   |                                                                                                                                            |
| `notebook.link`               | `fromNoteID`, `item`, `to`, `type`, `reason`                                  | `linked`, `replaced` or `unchanged`, and `isPrivate`                                               | `damaged`, `no-item`, `no-target`, `self-link`, `wrong-target`, `reason-required`, `loop`                                                  |
| `notebook.unlink`             | `fromNoteID`, `item`, `to`, `type`                                            | `unlinked` or `unchanged`                                                                          |                                                                                                                                            |
| `notebook.walk`               | `noteID`, `hops` from 1 to 3, `types`                                         | up to 200 records and the links between them, and whether it stopped short                         |                                                                                                                                            |
| `notebook.list-broken-links`  | nothing                                                                       | the first 50 links whose target is forgotten, the oldest edited note first, and how many there are |                                                                                                                                            |
| `notebook.retire`, `.restore` | `noteID`                                                                      | `retired` or `restored`, or `unchanged`                                                            | `damaged`                                                                                                                                  |
| `notebook.forget`             | `noteID`, `version`                                                           | `forgotten`                                                                                        | `stale`                                                                                                                                    |
| `notebook.open-private`       | `noteID`, `version`                                                           | the text, the text before it, and when you last opened the note                                    | `no-version`, `not-private`, `damaged`                                                                                                     |
| `notebook.list-linking`       | `subject`                                                                     | the notes that link to it. A private one has no title                                              |                                                                                                                                            |

A refusal is an object such as `{ kind: 'stale', version: 4 }`, and its words say what to do next.
Each operation that takes a `noteID` first refuses `not-found`. `stale` gives the current version,
and `no-match` on a read gives the number of parts. `unchanged` also covers an edit that leaves the
note as it was, which makes no version.

- **`notebook.write`** takes a text or a checklist, never both. Leaving out both is an error.
- **`retireAt`** is a time, and **`retireOn`** is a date alone. Giving both is an error. An edit
  with `retireAt: null` clears the date. For a retired note, a new date is refused as `retired`:
  restore the note first.
- **`notebook.read`** cuts a long text at a paragraph, a line or a space, into parts of 20,000 bytes
  that fit one result. `part: 'all'` gives the whole text to the page and to code. `find` gives up
  to 10 matches with the part each is in. The first part carries up to 25 links each way, with
  totals. The answer also gives the title and tags, `versionCount`, the time of the version read,
  `retireAtMs`, `retiredAtMs`, and whether the note is private, retired or a checklist. Checked
  items stay out unless `includeChecked` is set, and their count is always there.
- **`notebook.list`** and **`notebook.find`** give the title, tags, version, time of the last edit
  and number of notes that link to it, and whether it is a checklist, private or retired. `by` is
  `words`, `meaning` or `both`, and `both` when it is left out.
- **`tags`** keeps the notes that hold every tag given. Case makes no difference, and the first
  spelling stays.
- **`after`** is the `next` that the page before gave, or left out for the first page.
- **`include`** is `current` or `all`. Retired notes come only with `all`.
- **`notebook.walk`** follows links both ways and never gives the text of a note. It describes a
  record only when the caller may read that record, and otherwise gives its type and ID. It lists
  each forgotten record apart, and goes no further from it.
- **`notebook.forget`** checks `version` only when it is given. The page always sends the one you
  saw.

### Text edits

```ts
// libs/text-edit, NEW. Skills and instructions share it. Flat fields, because a model reads them.
interface TextEdit {
  body?: string; // the whole new text, alone
  changes?: readonly { find: string; replace: string; all?: boolean }[]; // 1 to 50, in order
  append?: string; // added at the end, after the changes
}

// maxLength counts characters
function applyTextEdit(text: string, edit: TextEdit, maxLength: number): TextEditResult;

type TextEditResult =
  | { kind: 'edited'; text: string }
  | { kind: 'refused'; refusal: { kind: 'body-and-changes' } }
  | { kind: 'refused'; refusal: { kind: 'no-match'; change: number } }
  | { kind: 'refused'; refusal: { kind: 'many-matches'; change: number; count: number } }
  | { kind: 'refused'; refusal: { kind: 'too-long' } };
```

Each change applies to the result of the one before it. When one fails, nothing is written. `change`
is the place of the one that failed, from 0. An edit that passes `maxLength` at any point is refused
as `too-long`, also when a later change would shorten the text again. nixie checks that before it
builds the longer text, because 50 changes that each double a text would fill its memory. A note
passes 50,000. `body-and-changes` covers a `body` beside `changes` or `append`.

### Checklists

```ts
// In the sealed body of a version. An item's number is its place from 1, and it never changes.
interface ChecklistItem {
  text: string; // up to 500 characters
  detail: string | null; // up to 2,000
  section: string | null; // up to 120
  isChecked: boolean;
}

// notebook.edit-checklist: each entry does one of these, and one bad entry refuses them all
changes: [
  { add: 'Order seed trays', section: 'Before spring' },
  { check: 2 },
  { uncheck: 3 },
  { edit: 4, text: 'Mend the vent', detail: null }, // null clears it
  { move: 5, section: null },
];
```

An item is never removed, only checked. The assistant reads a list as Markdown, such as
`- [ ] 4. Mend the vent` under `## Before spring`, and the 50,000 characters count that text.

### Links

```ts
// notebook.link
{
  fromNoteID: noteID,
  item: 4, // optional: one item of a checklist
  to: field.subject(), // any type. The model writes a short ID
  type: 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related',
  reason: 'both plan the same bed', // one line, and 'related' needs it
}

// In check, and again in apply, because the target can be forgotten while a card waits
if ((await tx.readSubjectState(to)) !== 'present') return refuse({ kind: 'no-target' });
```

- Two links are the same link when `fromNoteID`, `item`, `to` and `type` match.
- A link changes no version, so it never makes a waiting edit stale.
- `part-of` points at a note, and nixie refuses one that would close a loop. `supersedes` and
  `disputes` point at a note or a type in `mayBeDisputed`. `cites` and `related` take any type.
- `uses` names both ends. After a new `part-of` link, `apply` calls `tx.withdrawQuestions` for both.
  A loop through a longer chain is refused when you say yes.
- Unlinking works on a target that is forgotten, so the assistant can clear a broken link.

### Impact and cards

Reads change no data. Every change but a forget has `undoable: true`, since an older version,
`notebook.unlink` and `notebook.restore` bring the old state back. v2 marks linking and retiring as
not undoable today, so the starter rule `allow-notebook` covers them. That rule goes.

You see a card for a change only when a rule of yours makes it ask.

- A card for a text edit shows each passage beside its replacement, and what is added at the end.
- A card for a new note shows its title, its text and its tags. You can edit all three.
- When a note is private, each of those lines has `isPrivate: true`, and the sentence says only
  "Write a private note". You can open the lines through `kernel.result`, or answer without opening
  them.
- A card for a link shows both titles, and the title of a private note is a private line.
- A card for a forget shows the title, the version, how many versions and links go, and how many
  links from other notes stay and read as gone. The title of a private note is a private line.

## Private notes

```ts
// You, with "Show private" off, at the address of a private note
await you.act('notebook.read', { noteID });
// => { kind: 'private', noteID }, with no title

// With it on
await you.act('notebook.read', { noteID, showPrivate: true });
// => { kind: 'note', title, tags, links, versionCount, body: null, readAtMs, privateOpenedAtMs }

// "Open"
await you.act('notebook.open-private', { noteID });
// => { kind: 'opened', body, openItems, previousBody, openedBeforeAtMs }
```

- Turning on "Show private" records nothing. Opening records `notebook.private-opened`, through
  `recordsUse`, so it stays a read.
- `body` and `previousBody` are whole texts. For a checklist, `openItems` is its text without the
  checked items, so "Show checked" on the page opens nothing a second time. For a text it is null.
- The assistant sees `privateOpenedAtMs` when it reads the note. It is the later of that record and
  `tx.readPrivateOpenedAtMs(note)`, which knows of private lines that you opened on a card.
- `notebook.find` finds a private note for you by its words, but shows no passage of it.
- When the assistant reads any note, `notebook.read` records `notebook.note-read` in the same way.
  The answer's `readAtMs` is the time before this one, or null the first time.
- A repeat of the same "Open" request, after a lost connection, moves the mark once.
- An edit and a link say in `isPrivate` whether they touched a private note, because the activity
  page folds the words of an action by its output.
- An output that holds a private note is private, through `isPrivate(input, output)`, so the
  activity page folds it too.

## Events and tables

```ts
// notebook.note-written, -edited, -retired and -restored, from versions, as today
payload: { title, body, checklist, tags, isPrivate, retire: { atMs, setAtMs } | null }, // sealed
clear: { characters, model, threadID }, // NEW, on a written or edited note. The thread that asked

// notebook.linked, and notebook.unlinked, NEW
subject: { type: 'notebook.note', id: fromNoteID },
payload: { reason }, // sealed
clear: { item, to, type },
references: [{ role: 'links-to', target: to }], // forgetting the target leaves the link, as gone

// notebook.private-opened and notebook.note-read, NEW. Neither holds a word of the note
clear: { version },

interface NoteRow { // notebook_notes, beside the tables of versions
  note_id: string;
  edited_at_ms: number; // set by a write or an edit alone
  is_private: 0 | 1;
  retire_at_ms: number | null;
  opened_at_ms: number | null; // by you
  read_at_ms: number | null; // by the assistant
}

interface LinkRow { // notebook_links
  from_id: string;
  item: number | null;
  to_type: string;
  to_id: string;
  type: string;
  event_id: string; // holds the reason
  at_ms: number; // lists show links in the order they were made
}
```

- A new migration drops `notebook_version_privacy`, `notebook_note_events`, `notebook_copies`, and
  the columns of `notebook_notes` that versions already keeps. `edited_at_ms` stays, and lists sort
  by it. The `changed_at_ms` of versions also moves when a note is retired or restored.
- `notebook.versions` queries `notebook_note_versions` itself, a page at a time, because `history()`
  has no pages. The length, model and thread of each version are in its `clear_json`.
  `findAskingThread(tx.action.cause)` gives the thread, and `readThreadModel` its model.
- Titles, tags and text stay sealed. A list reads all the notes it needs with one `readMany`,
  filters by privacy from the table first and by tag second, and then cuts the page.
- Search follows memory: `encodeQuery` in `prepare`, then `readHits` with an `isVisible` that checks
  the table. A note is found by its title, its tags, its text and its checklist.
- The projection copies `isPrivate` and the date to retire from the sealed fields to the row. It
  clears the date when it applies a retired event, so a rebuild gives the same rows.
- `retireDue` looks each minute, with `runsWhileHeld: true`. It retires each due note and withdraws
  the note's cards.
- An edit that leaves out `retireAt` takes the date from the row, never from the version before it.
  A restored note would otherwise retire again. `setAtMs` is when the assistant gave the date, so
  giving a restored note its old date again still counts as a change.

## What the notebook shares with other features

```ts
// Each port takes the action that asks, and decides for itself what that action may read.

// For memory.recall, as readLinksTo. The keys are the IDs of the items. It is empty for an action
// that does not hold notebook.read. When you ask, private notes are left out, of the counts too.
type ReadLinksTo = WiredReadPort<
  [action: ActionOrigin, items: readonly SubjectRef[]],
  ReadonlyMap<string, LinksTo>
>;

interface LinksTo {
  notes: readonly { noteID: string; item: number | null; type: LinkType }[]; // up to 25, no title
  total: number;
  disputes: number;
  supersedes: number;
}

// For a code run that takes a note as a file. CodeText, NEW, belongs to the code feature.
const readText = kit.readPort(
  async (tx, action: ActionOrigin, noteID: string): Promise<CodeText | 'not-allowed' | null> => {
    const note = { type: 'notebook.note', id: noteID };

    if (!action.holds('notebook.read', [note])) return 'not-allowed';

    // The whole current version as Markdown, checked items too: { subject, text, isPrivate }.
    // null when it is unknown, forgotten or damaged, and when you ask for a private one
    return readWholeNote(tx, note, action);
  },
);

// The app writes describeRecord once, and passes it to memory too. The action is null for a card,
// which only you read. The answer is null when the action may not read the record.
type DescribeRecord = WiredReadPort<
  [action: ActionOrigin | null, subject: SubjectRef],
  string | null
>;

// a memory:  'greenhouse vent hours', its gist
// a message: 'you, 3 May 14:02: "Can you order the seed…"'
// a thread:  'the conversation', or the task's name, for the writer of a version
```

## The page

- **The list** has a search box, a box for tags, "Show private", "Show retired" and a link to
  "Check". The search and both switches stay in the address, so a reload keeps them. Each row shows
  whether the note is private or retired, its tags, its last edit, how many notes link to it, and
  the passage that matched. The page says when search by meaning has not reached every note.
- **A note** shows its text or its checklist, its tags, and when the assistant last read it. Checked
  items stay out of a checklist until you tick "Show checked".
- **The links** of a note are grouped by type, each with its reason and the item it starts from. A
  note, a memory or a moment opens from its title, and a message shows who wrote it, when, and its
  first words. The notes that link here come below. A link to a forgotten record reads "Gone" and
  says what kind of record it was. Nothing left says whether a forgotten note was private, so the
  reason of a link to one shows only with "Show private" on. "Check" does the same, and the activity
  page folds each result that held such a reason.
- **The history** gives the time, the writer, the model and the length of each version, and each one
  opens at an address of its own.
- **A private note** shows its title, tags, links and counts, with "Open" where the text goes. The
  history stays out until you open it. An opened note also shows what changed since the version
  before, word by word. At its address with the switch off, you see only that it is private, a "Show
  private" button and "Forget".
- **Pictures** in a note show only when nixie stores them. The page never loads one from the web.
- **"Check"** at `/notebook/check` lists the broken links, each with the note it starts from. It has
  "Show private" too.
- **Forget** is the only change you can make here. Its question names the note, how many versions
  and links go, and how many links from other notes stay as gone. When you look at an older version,
  it says that every version goes. The page reads a changed note again by itself, so when the note
  changes while the question is open, the question asks you to press "Keep" and read it again. You
  can forget a private note without opening it, and with "Show private" off the question gives no
  title and no counts.
- When you forget something that notes link to, `describeForget` lists them through
  `notebook.list-linking`, and says "a private note" in place of a private title. For a private note
  it lists nothing, because a list would show which notes link to it.
- The module names notes for other pages through `subjects`, which is NEW for the notebook. A
  private note is called "a private note" there too. It also sets `forgets` to `notebook.forget`, so
  a forget from another page tells the assistant as well.

## What the assistant is told

When you forget a note, the assistant reads one line on its next turn, such as "Robin forgot note
nte_4f2a". No turn starts for it, your own chat never shows it, and it never holds the title. The
message has the shape of the one for a forgotten message, and the forget sends it in the same
transaction:

```ts
const forgotten = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ shortID: z.string(), ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} forgot note ${shown.shortID}`,
});

await kit.uses.messages.deliver(tx.wired, options.threadID, 'forgotten', {
  key: `forgotten/${note.id}`,
  value: { shortID, ownerName: toSentenceStart(options.ownerName) },
  copies: [], // naming the note here would erase the line with it
  wake: false,
});
```

The assistant hears nothing about a note that it forgot itself.

## When something interrupts

| What happens                               | What the notebook does                                                                                                                                                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| You forget a note                          | Its versions, its own links and its row go, its cards are withdrawn, and results that showed it are erased                                                                                                                           |
| You forget what a note links to            | The link stays and reads as gone, until the assistant unlinks it                                                                                                                                                                     |
| All of nixie is paused, or was off         | A due note still retires during a pause, and at the next start after nixie was off                                                                                                                                                   |
| A note changes while its edit waits on you | Every card about the note is withdrawn, and the assistant can ask again                                                                                                                                                              |
| Search by meaning isn't ready              | Search uses words alone, and the result says so                                                                                                                                                                                      |
| A note can't be read                       | `list` and `read` give `{ kind: 'damaged', noteID }`, and `find` leaves it out. You can still forget it. Any change to its text or state, a link from one of its items and "Open" are refused as `damaged`, and `retireDue` skips it |
| A link's reason can't be read              | The link shows and its reason is marked as damaged                                                                                                                                                                                   |
| The same request comes twice               | It writes once, under the action's key                                                                                                                                                                                               |

## How it's built

Built today: write, edit of a whole text, list, find by words, read, versions, links between notes,
retire, forget, and a page without private notes.

1. Move the package to the tables above, with v1's limits, and give you your way in to private
   notes. Tests in `build-read-note`, `build-list-notes` and `build-find-notes` that expect
   `not-found` for you now expect `private`, or the note.
2. Add edits by change and by addition, on `libs/text-edit` from the web client's step, and
   checklists.
3. Change the shape of links, and add unlink, walk and the broken links. The import from v1 and the
   scripted replies of `bun verify` write links too, so they change in the same step.
4. Add search by meaning, reading in parts, restore and the worker.
5. Add the two ports, the line about a forget, and the page.

These v1 tests hold the behaviour to carry over:

- `modules/notebook/src/`: the tests in `tool/`, `note/`, `write/`, `link/`, `walk/`, `erasure/`,
  `event/` and `count/`, and those for broken links in `check/`
- `modules/api/src/notebook/create-notebook-procedures.heavy.test.ts`
- `apps/server/src/part/start-notebook-part.test.ts`
- `apps/web/src/routes/notebook.test.tsx` and `notebook.browser.test.ts`
- `apps/web/src/components/note-body.test.tsx`

Add these tests:

- A link to a message that never existed is refused.
- Two cards wait for `part-of` links in opposite directions. Saying yes to one closes the other.
- A history of three versions takes as many reads of the store as a history of one.
- A list with one damaged note shows the others.

Check these in a running nixie with `bun verify`, and add each to the notebook map of the `verify`
skill:

- The assistant writes an ordinary note and a private one that links to it. You see one note and no
  link, then turn on "Show private" and open the other.
- The assistant checks an item of a list, and the page shows it.
- You forget a note from the page, and the assistant's next turn hears of it.
- The assistant asks to forget a note, and you approve it.
