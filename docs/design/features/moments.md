# Moments

A moment is a stretch of a conversation that the assistant keeps under a title, such as the evening
where you settled how the garden gets watered. The assistant or a task keeps one when the exact
words will matter later. Opening it shows those words again, with what each tool returned, long
after nixie drops old tool results. You can add a note, and a model can add a reflection, written
later from a fresh reading.

## The whole feature in code

```ts
// The assistant keeps a stretch of its own thread.
await assistant.act('moments.keep', {
  first: 'msg_4k7d', // a message or a tool use, both edges included
  last: 'act_9p2x',
  title: 'How the garden gets watered',
});
// => { momentID: 'mom_7q3n', version: 1, keptThisWeek: 3 }

// A task reads it days later, and says what it makes of it.
await task.act('moments.read', { momentID: 'mom_7q3n', include: 'all' });
await task.act('moments.reflect', { momentID: 'mom_7q3n', version: 1, text: 'The order matters…' });

// You add a note on the moment's page.
await you.act('moments.note', { momentID: 'mom_7q3n', version: 2, text: 'Still true in winter.' });
```

## What changes from v1, and why

- **nixie copies the tool uses into the moment, and reads the messages where they are.** Tool
  results expire after a year and messages never do, so only the first need a copy. v1 pointed at
  both and had to spare the results from expiry.
- **A message in plain words reads the same to you and to the assistant.** Any other message in a
  moment, such as a task's report, reaches the assistant in the words of your page. A notice from
  nixie that names you then says "you", where the assistant would read your name. Text that another
  model wrote loses its own mark inside such a message, and text from a website keeps its own. The
  whole message is marked as text from outside. nixie stores such a message as facts and has one
  wording for it, which is written for you.
- **You pick instead of typing.** v1's page takes raw record numbers to move an edge and a memory's
  ID to link it. Here you pick the first and last message from the conversation, and the memory from
  a search.
- **The page builds the preview of a forget itself.** It shows the same things as v1's. The forget
  names the version you saw, and is refused when the words or the edges changed since. A line about
  backups comes before the forget, and one after it.
- **A link, a retirement and a restoration don't count as a change.** An edit made from what you
  read before one still goes through. In v1 a retirement makes an edit stale, and any of the three
  makes a forget stale. The words that you saw are the ones that go, so nothing is lost unseen.
- **Moments have an export of their own.** v1 writes them into the file of "Export memory". Here
  `/moments` has its own Export button, because memory knows nothing of moments.
- **A picture from another thread may not open.** A thread opens only the files that it made or was
  given, so a task that reads your moment may get the picture's marker alone. The
  [images](images.md) page has the same limit.
- **An addition: a tool use on your page opens to its kept words.** v1 shows only the tool's name.
- **The assistant looks up the rule decision beside a tool use with `actions_list`**, by the
  action's ID. v1 prints the decision inside the moment. In v2 a feature can't read what the rules
  decided.

Everything else stays. Five parts are easy to miss: a retired moment still opens by its ID and still
takes edits, a task may read a moment from any thread, only the model that wrote a reflection may
rewrite it, a page keeps your draft when another device changes the same field, and the assistant
hears when you forget a moment.

## What shouldn't come along

- **Keeping a moment yourself.** v1's API has a call for it that no page makes, so you have never
  been able to. You can ask the assistant to keep one.

## The parts and the wiring

```ts
// modules/moments. NEW, as is every name in it. What it imports exists.
const MOMENTS = versioned<MomentTables>()({
  owner: 'moments',
  type: 'moment',
  body: momentBody, // the title, the note, the reflections and the two edges
  undo: false,
});

export function createMoments(options: MomentOptions) {
  const kit = defineFeature<MomentTables>()({
    name: 'moments',
    subjects: {
      moment: { shortIDPrefix: 'mom', forget: 'plain' },
      'tool-use': { shortIDPrefix: 'mtu', forget: 'plain' },
    },
    migrations: [...MOMENTS.migrations, ...MOMENT_MIGRATIONS],
    uses: {
      search: search.use(MOMENT_TEXTS), // title, note and reflections, by words and by meaning
      messages: threads.messages.use({ kept, forgotten }), // what the conversation is told
    },
  });

  return {
    feature: kit.feature({ about: 'keep stretches of a conversation.', operations, projections }),

    // "Moments kept this week: 3 (2 by you, 1 by another of your tasks). 1 is waiting for a reflection."
    readWeekLine: kit.readPort((tx) => readWeekLine(tx)),

    // The active moments linked to each item, for a feature that shows them. For each item with any:
    // { moments: { momentID, title }[], total }. It is empty for an action that may not use
    // moments.read.
    readLinksTo: kit.readPort((tx, action: ActionOrigin, items: readonly SubjectRef[]) =>
      readLinksTo(tx, action, items),
    ),
  };
}
```

```ts
// The distribution wires it.
const moments = createMoments({
  conversationThreadID: CONVERSATION_THREAD_ID,
  linksTo: ['memory.item'], // the types of subject that a moment may link to
  ownerName,

  readRecord: threading.readRecord,
  readToolUses: running.readToolUses,
  readThreadModel: running.readThreadModel, // => { provider, model }
  readTask, // (wired, threadID) => { name, task }, so what shows the name is erased with the task

  wordForUser: running.wordForUser, // a stored message in words

  // Built over memory's describeItem and itemSearch, NEW. Null in an app without memory, which then
  // has no links
  linked: {
    describe, // (wired, action, item) => { shortID, words }, or null unless you ask
    search: remembering.itemSearch, // for the page's "Link a memory"
    cutResult, // (toolUse) => what a moment keeps of its result: a recall keeps IDs and versions
    readResult, // (wired, action, toolUse) => the kept result, a recall with its words for you
  },
});

// The line in the session prompt that tells the assistant to keep moments, in SESSION_PARTS.places.
placementMoment: {
  text: "\n- Keep a stretch of the conversation as a moment when you'll want its exact words later.",
  features: ['moments'],
},

// The capabilities table says who may use each. threads is the conversation and the tasks.
'moments.keep': threads,
'moments.edit': ['you', ...threads],
'moments.reflect': threads,
'moments.link': ['you', ...threads],
'moments.unlink': ['you', ...threads],
'moments.retire': threads,
'moments.restore': threads,
'moments.find': ['you', ...threads],
'moments.read': ['you', ...threads],
'moments.note': ['you'],
'moments.remove-reflection': ['you'],
'moments.list-holding': ['you'],
'moments.find-items': ['you'],
'moments.forget': ['you'],
```

It adds no starter rule. The rules that allow reads, and changes inside nixie that can be undone,
already cover all but two. `moments.remove-reflection` and `moments.forget` can't be undone, and you
press them yourself.

## The detail a builder needs

### Operations

Every change but a link names the `version` it was made from. When the moment moved on, the refusal
is `stale` with the current version. An unknown or forgotten moment is `not-found`.

| Operation                    | Input beside `momentID` and `version`                                                               | Returns                               | Its own refusals                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------- |
| `moments.keep`               | `first`, `last`, `title`, and no ID or version                                                      | `momentID`, `version`, `keptThisWeek` | `not-on-your-thread`, `wrong-order`                                  |
| `moments.edit`               | `title`, or `first` and `last` together                                                             | `version`                             | the two above, `unchanged`                                           |
| `moments.reflect`            | `text`, `reflectionID?` to rewrite one                                                              | `version`, `reflectionID`             | `no-such-reflection`, `not-your-reflection`, `no-model`, `unchanged` |
| `moments.note`               | `text`                                                                                              | `version`                             | `unchanged`                                                          |
| `moments.remove-reflection`  | `reflectionID`                                                                                      | `version`                             | `no-such-reflection`                                                 |
| `moments.link`, `.unlink`    | `itemID`, and no version                                                                            | nothing                               | `no-such-item`, `already-linked`, `not-linked`                       |
| `moments.retire`, `.restore` | nothing                                                                                             | `version`                             | `already-retired`, `not-retired`                                     |
| `moments.find`               | `query?`, `from?`, `to?`, `threadID?`, `includeRetired?`, `after?`, `limit?` of 1 to 50, or else 10 | `moments`, `next`, `isMeaningReady`   |                                                                      |
| `moments.read`               | `include?` of `conversation` or `all`, `after?`, and no version                                     | one page, below                       |                                                                      |
| `moments.list-holding`       | `subject`: a message, an action or a memory, and no ID or version                                   | `momentIDs`, `hasToolUses`            |                                                                      |
| `moments.find-items`         | `query`, and no ID or version                                                                       | up to 10 `items` with their words     |                                                                      |
| `moments.forget`             | nothing                                                                                             | `mayLeaveQuotes?`                     |                                                                      |

- A title takes 120 characters. A note and a reflection take 4,000 each. A query takes 500.
- `first` and `last` are `field.subject(['threads.message', 'kernel.action'])`, so the model gives a
  short ID. It sees the ID of each message sent to it, and never the ID of its own reply or of a
  tool use. The tool's description points it at `log_read` for a message and at `actions_list` for a
  tool use. A tool use's place comes from `readToolUses({ threadID, limit: 1, actionID })`.
- `itemID`, and each of `items` in a read, is a `field.subject`, because `linksTo` can name more
  than one type.
- Memory's `damaged` refusal is here too, for a moment whose words no longer open. It can still be
  forgotten.
- The thread is always the one that asks, found from the action's cause with `findAskingThread`. A
  thread keeps, or moves the edges of, a stretch of its own alone. You may move the edges of any
  moment, within the thread it is from.
- A reflection stores the provider and the model of the asking thread as it is saved, and the date.
  It may be rewritten when both match. When you change the thread's model while a reflection waits
  for your approval, nixie credits the new model.
- One task run may use `moments.reflect` 3 times, rewrites included. The tasks feature counts them,
  as it opens each run with a `maxActions` that the distribution sets. The fourth is refused with
  the reason. The conversation has no such limit.
- `moments.list-holding` lists the moments whose stretch has the subject, the retired ones too,
  because they still open. `hasToolUses` says whether any moment keeps a tool use, since nixie can't
  tell what its result quotes.
- `moments.link` checks the item with `tx.readSubjectState`, so a retired memory can be linked and a
  forgotten one can't.
- With a query, `moments.find` returns one page, best match first. Without one, it lists the newest
  first and pages. While search by meaning isn't ready it searches by words, and `isMeaningReady` is
  false. Each entry has the ID, the title, when and by whom it was kept, when it was last edited,
  its state, its version and its number of reflections. Your page asks for 50 and shows the matches
  of a search newest first, as v1 does. Only you get `lastForgetSeq`, the place in the log of the
  newest forget of anything, which the export compares.
- Changes name the moment in `uses` and call `tx.withdrawQuestions`, as the notebook's do. Each card
  shows the title and the words that change. A link and its removal withdraw them too.
- `note`, `reflect` and `edit` name the moment as their source. A forget of the moment then erases
  the words from the records of those actions. What a model typed into the call stays stored in its
  transcript, because [a forget is narrow](../../decisions/0072-forget-is-narrow.md). nixie never
  sends that call to a model again, because the forget erases the end of the tool use. A summary
  that the model wrote earlier can still repeat the words.

### What a read returns

```ts
interface MomentPage {
  title: string;
  isTitleYours: boolean;
  version: number;
  state: 'active' | 'retired';
  threadID: string;
  keptAtMs: number;
  editedAtMs: number | null;
  first: { subject: SubjectRef | null; atMs: number | null }; // the two edges
  last: { subject: SubjectRef | null; atMs: number | null };
  recordCount: number; // the messages and tool uses in the stretch, for the forget's preview
  note: { text: string; atMs: number } | null; // on the first page
  // text is marked as text from outside, since a task may have written it
  reflections: { reflectionID: string; model: string; text: string; atMs: number }[];
  // The linked memories. Anyone but you gets null for both, and words is null when it can't be read
  items: { subject: SubjectRef; shortID: string | null; words: string | null }[];
  entries: (Said | PassedOn | ToolUse)[];
  next: string | null;
}

// Said and PassedOn have the shapes of threads.read, so words by neither you nor the assistant are
// marked as text from outside, and fileIDs lists the pictures. text is null for a gap.
interface ToolUse {
  actionID: string | null;
  name: string;
  outcome: ToolUseOutcome | null;
  atMs: number;
  input: string | null; // both marked as text from outside
  result: string | null;
  isCut: boolean;
}
```

- A page holds 20,000 bytes of JSON, about 6,000 tokens. It gives the note first, then the
  reflections, then the entries in the order they happened. Only an entry too long for a page of its
  own is cut, and never for you, so your page and the export hold every word.
- `conversation` returns the messages alone, and `all` adds the tool uses. The assistant gets
  `conversation` unless it asks.
- A message of plain words shows its own text. Any other goes through `wordForUser`, whoever asks,
  and a thread reads it as text from outside.
- A picture opens as it does anywhere else. A task that was never given the file reads its marker.

### What is stored

```ts
// moments.moment-written and moments.moment-edited, written by versioned. The body is sealed.
{
  title, isTitleYours,
  note: { text, atMs } | null,
  reflections: [{ reflectionID, provider, model, text, atMs }],
  threadID, firstSeq, lastSeq, recordCount, // also in clear, for the table of stretches
}

// One for each tool use in the stretch, in the transaction that keeps it.
await tx.append({
  kind: 'moments.tool-use-kept',
  subject: tx.newSubject('moments.tool-use'),
  clear: { momentID, seq, position, atMs, actionID, name, outcome }, // stays after a forget of the words
  payload: { input, result },
  copies: [moment, ...(actionID === null ? [] : [{ type: 'kernel.action', id: actionID }])],
});

// moments.linked and moments.unlinked, each with copies: [item].
```

Beside the four tables that `versioned` makes, the feature has `moments_stretches` (the thread, both
edges, when it was kept and the number of reflections), `moments_tool_uses` and `moments_links`.

- The action stands in `copies` and never as a `quotes` reference, because expiry erases what quotes
  a result and leaves what copies it.
- `readToolUses` gives up to 200 tool uses that overlap the places you ask for. Ask again from the
  place after the last one, and keep only those whose own `seq` is inside the stretch and past the
  last one you copied.
- A copied `memory_recall` keeps the IDs and versions of what it returned, as v1's does, and none of
  the words. When you open the page or export the moment, each memory that is still there gets its
  text of now, as `textNow`. The assistant gets the IDs, which it can pass to `memory_recall`.
- `memory.recall` takes `readLinksTo`, so a recalled fact shows up to 25 moments that link to it,
  the oldest first, and how many there are. A forget of the moment takes its title out of each
  answer that showed it.
- `recordCount` is counted when a moment is kept and when an edge moves.
- Moving an edge copies the tool uses that the stretch gained and has no copy of. A copy that falls
  outside stays stored and is not shown.
- A tool use that is private, forgotten or expired is copied with no words. So is one that hasn't
  ended: nixie learns only at its end which action it was and whether it is private.

### On the page

- `/moments` lists the moments, newest first, with a search and "Show retired moments".
- `/moments/<momentID>` shows the title with Rename, your note, the reflections with Remove, the
  linked memories, each with a link to it and Remove, and the conversation. A tool use is one line
  with its name and outcome. It opens to the kept words and links to its record in the activity.
- Each linked memory shows its short ID and its text, which `moments.read` gives. The read never
  makes a fact look recently used.
- "Link a memory" searches with `moments.find-items`, and links the one you pick. It searches as the
  memory page does, and `prepare` encodes the query.
- The linked memories are left out in an app without memory.
- "Move the edges" reads the thread with `threads.read`, forward and back from the time of `first`.
  `from` reads forward, and `to` with `newestFirst` reads back. `include` names all three kinds of
  speaker, because a moment holds what tasks and features sent too. The read leaves out a message
  whose sentence nixie writes from facts, such as a task's report or a reminder, so you can't mark
  one as the first or the last. A stretch around it still holds it. When you ask for more, the page
  reads the next messages on that side, however far off in time they are. You mark the first message
  and the last.
- **Export** reads every moment page by page, the retired ones too, and saves one JSON file from the
  browser. It holds the note, the reflections, the links and the whole stretch, with the rule
  decision beside each tool use from `kernel.activity`. When something was forgotten while it read,
  it reads everything again, so the file holds no forgotten words. Locking the browser stops it, and
  a half-read export saves nothing.
- Each message has the shared Forget, so you can forget one from here. It then shows as a gap.
- A turn that kept a moment ends with "Kept a moment: How the garden gets watered", a link to open
  it, and an offer to add a note. The browser remembers when you skip the offer. This is the
  module's `useTimelineNotes`, which reads `moments.find` with the `threadID` on show, so a moment
  that a task kept shows on the task's thread. Passing the hook that thread is NEW, in the web
  client.
- Forgetting a moment uses the shared confirmation. It lists the title, your note, each reflection
  with its model and date, and the number of links. It says that the 12 records of the conversation
  stay, as does a message that quotes the moment. The shared line about backups stands there too,
  before you press. Afterwards the page says that the moment is forgotten and what your backups
  still keep, with "Back to the moments".
- The module's `describeForget` adds to the forget of a message or an action, from
  `moments.list-holding`: "It is part of 2 moments. Each keeps its place and shows a gap there."
  When any moment keeps a tool use, the forget of a message, an action or one memory also says: "A
  tool use that a moment keeps can still hold these words, such as a read of the log. Forget that
  tool use, or the moment. An imported tool use goes only with its moment." When you forget several
  memories at once, the confirmation leaves this out.

### What the assistant is told

Both messages set `isForThread: true`, so your own chat never shows them.

- When a task keeps a moment, the conversation gets a message with `wake: false`: "Another of your
  tasks (Garden plan) kept a moment: How the garden gets watered. Moment mom_7q3n. Moments kept this
  week: 3." The title and the task's name are each marked as a model's words. It copies the moment
  and the task, so it goes when either does.
- When you forget a moment, the conversation gets "Alex forgot moment mom_7q3n" with `wake: false`,
  in the shape of the conversation's own message about a forgotten message:
  `{ momentID, ownerName }`, shown as `events`. `moments.forget` delivers it in the same
  transaction. It copies nothing, so it outlives the moment, and it holds no words of it.
- When the conversation's context opens, its status lines include `readWeekLine`. The week is the
  last 7 days, retired moments included.

### When something is forgotten

| You forget                                       | The moment                                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| A message in it                                  | Shows a gap there. The note and the reflections stay                                        |
| A tool use in it                                 | Keeps the tool's name and outcome, and loses the words                                      |
| The task whose thread it is from                 | Shows gaps for that thread's messages, loses the task's name, and stays until you forget it |
| A memory that a kept `memory_recall` returned    | Keeps the memory's ID and version, and loses its words                                      |
| Anything else that a kept tool use read or wrote | Can still hold the kept words. Forget that tool use, or the moment                          |
| What an imported tool use read or wrote          | Can still hold the kept words. Forget the moment, because that tool use names no action     |
| A linked memory                                  | Loses the link                                                                              |
| The moment                                       | Goes with its versions, copies and links. The conversation is untouched                     |

## How it's built

The record of any thread, the tool uses between two places, the words of a message, versions and
search are built. `useTimelineNotes` takes its thread in the web client's own step, which comes
first. These steps are left, in order:

1. The package, with `keep`, `edit`, `read` and `find`, and its rows in the capabilities table.
2. `note`, `reflect`, `remove-reflection`, `link`, `unlink`, `find-items`, `retire`, `restore`,
   `list-holding` and `forget`.
3. The two messages to the conversation, the status line and `placementMoment`.
4. The web module, with the export.
5. The importer, `migration/v1-moments`. It writes the copies of the tool uses too, because v1 only
   points at them. The conversation importer gives the messages new places in the log, one after the
   other, with no room between them. So an imported tool use takes the place of a message, and its
   `position` orders it there: below 0 before the message, above 0 after it. A tool use that v2 kept
   has a place of its own, and position 0. A moment that v1 kept on a task's thread arrives with its
   title, note, reflections and tool uses, and without the messages, because v2 keeps those only in
   the imported history. The report names each such moment.
6. The example task that reflects on up to 3 moments a day, from v1's
   `docs/guides/examples/moment-reflection/`, as a guide. It uses `moments.reflect`, which refuses
   the fourth call of one task run.

These v1 tests say what it must do:

- `modules/memory/src/moment/**/*.test.ts`, above all `write-kept-moment`, `write-moment-edit`,
  `write-moment-link`, `read-moment`, `read-moment-matches` and `kept/build-moment-kept-kind`. Leave
  out what they say of the parts under "What shouldn't come along".
- `modules/memory/src/forgotten/build-forgotten-kind.test.ts`, for what it says of moments.
- `apps/web/src/components/moment-view.test.tsx`, `moment-timeline.test.tsx`,
  `moment-kept-notice.test.tsx` and `moment-forget-control.test.tsx`.
- `apps/server/e2e/runtime-moment-images.test.ts` and `runtime-moment-reflection-example.test.ts`.

New tests prove that a kept tool use outlives the expiry of its result, that a forget of the action
erases the copy, and that a task's report in a moment reaches the assistant as text from outside.

With `bun verify`, let the scripted model keep a stretch that holds a tool use. Open it from the
line under the turn, add a note, forget one of its messages and see the gap, then forget the moment
and see the conversation unchanged.
