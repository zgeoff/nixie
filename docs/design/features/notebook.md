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
await act('notebook.link', { from: noteID, to: memory, type: 'cites' });

// modules/notebook
export function notebook(options: NotebookOptions) {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'nte' } },
    migrations: [...notes.migrations, ...NOTEBOOK_MIGRATIONS],
    uses: {
      search: search.use(NOTE_TEXTS), // NEW here: notes are found by meaning
      messages: threads.messages.use({}), // NEW here: tells the assistant what you forgot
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

// apps/nixie: the wiring
const notes = notebook({
  isOwner, // in place of assistantActorID. Private means private from you
  threadID: CONVERSATION_THREAD_ID, // NEW: who hears that you forgot a note
  ownerName, // NEW: your name, for that line
  tellsForgets: true, // NEW: false says nothing
  readLabels, // NEW: what to call a memory, a moment or a message that a note links to
  readModel, // NEW: the model of the thread that asked for an action, for the history
  readZone, // NEW: your time zone, for a note that retires on a date
  mayBeDisputed: ['memory.item'], // NEW: what 'supersedes' and 'disputes' take beside a note
  maxNotes: 250, // NEW
  noteChars: 50_000, // NEW as an option
});

const startsLoaded = ['notebook.edit', 'notebook.find', 'notebook.read', 'notebook.write'];
// The other notebook tools wait for a search.
({ surfaces: [createToolSurface({ startsLoaded }), execute.surface] });

memory({ readLinksTo: notes.readLinksTo }); // NEW: a recalled fact shows the notes that link to it

code({ readNote: notes.readText }); // NEW: a code run takes a note as an input file

// apps/nixie: who may call what
const threads = ['conversation', 'tasks'];
({
  'notebook.read': ['you', ...threads], // the same for list, find and versions
  'notebook.forget': ['you', ...threads],
  'notebook.write': threads, // the same for edit, edit-checklist, link, unlink, retire and restore
  'notebook.walk': threads,
  'notebook.list-broken-links': ['you', ...threads],
  'notebook.open-private': ['you'], // the same for list-linking
});

// No starter rule of its own. allow-reads covers the reads, and allow-undoable-changes covers every
// change but a forget. No rule covers notebook.forget, so the assistant's own forget asks you.
```

## What changes from v1, and why

- **The assistant asks you before it forgets a note.** A forget is the one everyday change to the
  notebook that nothing can bring back. Retiring still never asks.
- **A link must point at something nixie still has.** The assistant can link to any record it can
  name: a note, a memory, a moment, a message or an action. nixie refuses an ID that it never gave
  out, and a record you have forgotten.
- **A card that can no longer succeed closes.** When a new link makes another waiting link
  impossible, nixie withdraws the card of the second one.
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
- The assistant can retire a note on a date alone, which means the first moment of that day in your
  time zone.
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

## Operations

"You" sees private notes only with `showPrivate: true`, which `list`, `find`, `read`, `versions` and
`list-broken-links` take. Without it, private notes and the links to and from them are left out of
every list and count, so an ordinary note never shows that a private one links to it. Any other
caller always sees everything, and nixie ignores the field.

| Operation                     | Input                                                                         | Gives back                                                                                       |
| ----------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `notebook.write`              | `title`, `body` or `checklist`, `tags`, `isPrivate`, `retireAt` or `retireOn` | `noteID`, `shortID`, `version`                                                                   |
| `notebook.edit`               | `noteID`, `version`, a text edit, any of the fields above                     | `version`                                                                                        |
| `notebook.edit-checklist`     | `noteID`, `version`, `changes`                                                | `version`, and `added`, the numbers of the new items                                             |
| `notebook.read`               | `noteID`, `version`, `part` or `find`, `includeChecked`                       | the note, one part of its text, and its links                                                    |
| `notebook.versions`           | `noteID`, `cursor`                                                            | 50 a page, newest first: number, time, writer, model and length                                  |
| `notebook.list`               | `tags`, `order`, `include`, `cursor`                                          | 20 a page, by last edit. `order` is `newest` or `oldest`                                         |
| `notebook.find`               | `query`, `by`, `tags`, `include`, `cursor`                                    | 20 a page, best first, each with its score and the passage that matched, and how it was searched |
| `notebook.link`, `.unlink`    | `from`, `item`, `to`, `type`, and `reason` for a link                         | `linked`, `replaced` or `unchanged`; `unlinked` or `unchanged`                                   |
| `notebook.walk`               | `noteID`, `hops` from 1 to 3, `types`                                         | up to 200 records and the links between them, and whether it stopped short                       |
| `notebook.list-broken-links`  | nothing                                                                       | the first 50 links whose target is forgotten, and how many there are                             |
| `notebook.retire`, `.restore` | `noteID`                                                                      | `retired` or `restored`, or `unchanged`                                                          |
| `notebook.forget`             | `noteID`, `version`                                                           | `forgotten`                                                                                      |
| `notebook.open-private`       | `noteID`, `version`                                                           | the text, the text before it, and when you last opened the note                                  |
| `notebook.list-linking`       | `subject`                                                                     | the notes that link to it. A private one has no title                                            |

- **`notebook.write`** takes a text or a checklist, never both. Leaving out both is an error.
- **`retireAt`** is a time, and **`retireOn`** is a date alone. Giving both is an error. An edit
  with `retireAt: null` clears the date. For a retired note, a new date is refused with `RETIRED`:
  restore the note first.
- **`notebook.read`** cuts a long text at a paragraph, a line or a space, into parts of 20,000 bytes
  that fit one result. `part: 'all'` gives the whole text to the page and to code. `find` gives up
  to 10 matches with the part each is in. The first part carries up to 25 links each way, with
  totals. Checked items stay out unless `includeChecked` is set, and their count is always there.
- **`notebook.list`** and **`notebook.find`** give the title, tags, version, time of the last edit
  and number of notes that link to it, and whether it is a checklist, private or retired. `by` is
  `words`, `meaning` or `both`, and `both` when it is left out.
- **`tags`** keeps the notes that hold every tag given. Case makes no difference, and the first
  spelling stays.
- **`include`** is `current` or `all`. Retired notes come only with `all`.
- **`notebook.walk`** follows links both ways and never gives the text of a note. `readLabels` gives
  a record's title only when the caller may read that record. Otherwise the walk gives its type and
  ID. It lists each forgotten record apart, and goes no further from it.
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

function applyTextEdit(text: string, edit: TextEdit): TextEditResult;

type TextEditResult =
  | { kind: 'edited'; text: string }
  | { kind: 'refused'; refusal: { code: 'BODY_AND_CHANGES' } }
  | { kind: 'refused'; refusal: { code: 'NO_MATCH'; change: number } }
  | { kind: 'refused'; refusal: { code: 'MANY_MATCHES'; change: number; count: number } };
```

Each change applies to the result of the one before it. When one fails, nothing is written.
`BODY_AND_CHANGES` covers a `body` beside `changes` or `append`.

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
  from: noteID,
  item: 4, // optional: one item of a checklist
  to: field.subject(), // any type. The model writes a short ID
  type: 'supersedes' | 'disputes' | 'part-of' | 'cites' | 'related',
  reason: 'both plan the same bed', // one line, and 'related' needs it
}

// In check, and again in apply, because the target can be forgotten while a card waits
if ((await tx.readSubjectState(to)) !== 'present') return refuse({ code: 'UNKNOWN_TARGET' });
```

- Two links are the same link when `from`, `item`, `to` and `type` match.
- A link changes no version, so it never makes a waiting edit stale.
- `part-of` points at a note, and nixie refuses one that would close a loop. `supersedes` and
  `disputes` point at a note or a type in `mayBeDisputed`. `cites` and `related` take any type.
- `uses` names both ends. After a new `part-of` link, `apply` calls `tx.withdrawQuestions` for both.
  This also closes other cards about the two notes, and the assistant can ask again. A loop through
  a longer chain is refused when you say yes.
- Unlinking works on a target that is forgotten, so the assistant can clear a broken link.

### Refusals

A refusal says what to do next. nixie checks them in this order.

| Operation        | Refusals                                                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `write`          | `NOTEBOOK_FULL`, `NOTE_TOO_LONG`                                                                                                                                  |
| `edit`           | `NOT_FOUND`, `DAMAGED`, `NOTHING_TO_CHANGE`, `BODY_AND_CHANGES`, `VERSION_REQUIRED`, `STALE_VERSION`, `IS_CHECKLIST`, `NO_MATCH`, `MANY_MATCHES`, `NOTE_TOO_LONG` |
| `edit-checklist` | `NOT_FOUND`, `DAMAGED`, `STALE_VERSION`, `NOT_CHECKLIST`, `UNKNOWN_ITEM`, `NOTHING_TO_CHANGE`, `NOTE_TOO_LONG`                                                    |
| `read`           | `NOT_FOUND`, `UNKNOWN_VERSION`, `UNKNOWN_PART`                                                                                                                    |
| `link`           | `NOT_FOUND`, `UNKNOWN_ITEM`, `UNKNOWN_TARGET`, `SELF_LINK`, `BAD_LINK`, `REASON_REQUIRED`, `PART_OF_LOOP`                                                         |
| `open-private`   | the same as `read`, and `NOT_PRIVATE`                                                                                                                             |
| `forget`         | `NOT_FOUND`, `STALE_VERSION`                                                                                                                                      |

`STALE_VERSION` gives the current version. `versions`, `walk`, `unlink`, `retire` and `restore`
refuse only `NOT_FOUND`.

### Impact and cards

Reads change no data. Every change but a forget has `undoable: true`, since an older version,
`notebook.unlink` and `notebook.restore` bring the old state back. v2 marks linking and retiring as
not undoable today, which is why they have a starter rule. That rule goes.

You see a card for a change only when a rule of yours makes it ask.

- A card for a text edit shows each passage beside its replacement, and what is added at the end.
- A card for a new note shows its title, its text and its tags. You can edit all three.
- When a note is private, each of those lines has `isPrivate: true`, and the sentence says only
  "Write a private note". You can open the lines through `kernel.result`, or answer without opening
  them.
- A card for a link shows both titles, and the title of a private note is a private line.
- A card for a forget shows the title, the version, how many versions and links go, and how many
  links from other notes stay and read as gone.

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
// => { kind: 'opened', body, previousBody, openedBeforeAtMs }
```

- Turning on "Show private" records nothing. Opening records `notebook.private-opened`, through
  `recordsUse`, so it stays a read.
- The assistant sees `privateOpenedAtMs` when it reads the note. It is the later of that record and
  `tx.readPrivateOpenedAtMs(note)`, which knows of private lines that you opened on a card.
- `notebook.find` finds a private note for you by its words, but shows no passage of it.
- When the assistant reads any note, `notebook.read` records `notebook.note-read` in the same way.
  The answer's `readAtMs` is the time before this one, or null the first time.
- A repeat of the same "Open" request, after a lost connection, moves the mark once.
- An output that holds a private note is private, through `isPrivate(input, output)`, so the
  activity page folds it too.

## Events and tables

```ts
// notebook.note-written, -edited, -retired and -restored, from versions, as today
payload: { title, body, checklist, tags, isPrivate, retireAtMs }, // sealed
clear: { characters, model }, // NEW, on a written or edited note

// notebook.linked, and notebook.unlinked, NEW
subject: { type: 'notebook.note', id: from },
payload: { reason }, // sealed
clear: { item, to, type },
references: [{ role: 'links-to', target: to }], // forgetting the target leaves the link, as gone

// notebook.private-opened and notebook.note-read, NEW. Neither holds a word of the note
clear: { version },

interface NoteRow { // notebook_notes, beside the tables of versions
  note_id: string;
  is_private: 0 | 1;
  retire_at_ms: number | null;
  opened_at_ms: number | null; // by you
  read_at_ms: number | null; // by the assistant
}

interface VersionRow { // notebook_version_facts, NEW, beside the versions table
  event_id: string;
  characters: number;
  model: string | null; // null when no model wrote it
}

interface LinkRow { // notebook_links
  from_id: string;
  item: number | null;
  to_type: string;
  to_id: string;
  type: string;
  event_id: string; // holds the reason
}
```

- A new migration drops `notebook_version_privacy`, `notebook_note_events`, `notebook_copies`, and
  the columns of `notebook_notes` that versions already keeps.
- An old `notebook.linked` event that points at another note still reads. The projection leaves out
  one that points at a bare event, since nothing checked it.
- Titles, tags and text stay sealed. A list reads all the notes it needs with one `readMany`,
  filters by privacy from the table first and by tag second, and then cuts the page.
- Search follows memory: `encodeQuery` in `prepare`, then `readHits` with an `isVisible` that checks
  the table. A note is found by its title, its text and its checklist.
- The projection copies `isPrivate` and `retireAtMs` from the sealed fields to the row. It clears
  the date when it applies a retired event, so a rebuild gives the same rows.
- `retireDue` looks each minute, with `runsWhileHeld: true`. It retires each due note and withdraws
  the note's cards.
- An edit that leaves out `retireAt` takes the date from the row, never from the version before it.
  A restored note would otherwise retire again.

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

// Passed in by the distribution, for a walk and for the links of a note. A record that the action
// may not read has no entry.
type ReadLabels = WiredReadPort<
  [action: ActionOrigin, subjects: readonly SubjectRef[]],
  ReadonlyMap<string, RecordLabel>
>;

interface RecordLabel {
  title: string; // a memory's gist, a moment's title, or the first words of a message
  said?: { by: string; atMs: number }; // a message only
}

// Passed in by the distribution, from the agent's readThreadModel. null when no model asked.
type ReadModel = WiredReadPort<[action: ActionOrigin], string | null>;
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
  says what kind of record it was.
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
  it says that every version goes. When the note has changed since the page loaded, it asks you to
  reload first. You can forget a private note without opening it, and with "Show private" off the
  question gives no title and no counts.
- When you forget something that notes link to, `describeForget` lists them through
  `notebook.list-linking`, and says "a private note" in place of a private title.
- The module names notes for other pages through `subjects`, which is NEW for the notebook. A
  private note is called "a private note" there too. It also sets `forgets` to `notebook.forget`, so
  a forget from another page tells the assistant as well.

## What the assistant is told

When you forget a note, the assistant reads one line on its next turn, with your name and the short
ID of the note. No turn starts for it, and the line never holds the title. The forget and the line
are one transaction:

```ts
await kit.uses.messages.deliver(tx.wired, options.threadID, 'text', {
  key: `forgot/${note.id}`,
  value: `${ownerName} forgot note ${shortID}`,
  copies: [], // naming the note here would erase the line with it
  wake: false,
});
```

The assistant hears nothing about a note that it forgot itself.

## When something interrupts

| What happens                               | What the notebook does                                                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| You forget a note                          | Its versions, its own links and its row go, its cards are withdrawn, and results that showed it are erased  |
| You forget what a note links to            | The link stays and reads as gone, until the assistant unlinks it                                            |
| All of nixie is paused, or was off         | A due note still retires during a pause, and at the next start after nixie was off                          |
| A note changes while its edit waits on you | Every card about the note is withdrawn, also one that only adds to the end, and the assistant can ask again |
| Search by meaning isn't ready              | Search uses words alone, and the result says so                                                             |
| A note can't be read                       | `list` and `read` give `{ kind: 'damaged', noteID }`, and `find` leaves it out. You can still forget it     |
| A link's reason can't be read              | The link shows and its reason is marked as damaged                                                          |
| The same request comes twice               | It writes once, under the action's key                                                                      |

## How it's built

Built today: write, edit of a whole text, list, find by words, read, versions, links between notes,
retire, forget, and a page without private notes.

1. Move the package to the tables above, with v1's limits, and give you your way in to private
   notes. Tests in `build-read-note`, `build-list-notes` and `build-find-notes` that expect
   `not-found` for you now expect `private`, or the note.
2. Add `libs/text-edit`, edits by change and by addition, and checklists.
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

Add a test for each fault that v1 or v2 has today:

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
