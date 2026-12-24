# Memory

## What you get

nixie remembers facts about you, about the two of you and about itself, and each fact says where it
came from. The few facts you pin are in front of the assistant all the time. It also sees a short
index of the rest, and a fact comes up by itself when your message mentions it. The assistant
writes, corrects, sorts and retires facts without asking, and each change shows under the turn with
an undo. On the memory page you find a fact among hundreds, correct it, retire it, or forget it for
good.

## The whole feature in code

```ts
// The assistant saves a fact.
await act('memory.remember', {
  subject: 'owner', // 'owner' is about you, 'shared' about you both, 'self' about the assistant
  text: 'The library opens at ten on Sundays.',
  gist: 'library Sunday hours',
  topic: 'Places/Library',
  triggers: ['library opening hours'], // optional phrases that bring the fact up in a turn
  from: [{ type: 'threads.message', id: messageID }], // the model writes msg_ad3a
});
// => { kind: 'written', itemID, shortID: 'mem_7k2p', version: 1 }

// modules/memory
export function memory(options: MemoryOptions) {
  const kit = defineFeature<MemoryTables>()({
    name: 'memory',
    subjects: { item: { shortIDPrefix: 'mem' } },
    migrations: [...items.migrations, ...MEMORY_MIGRATIONS],
    uses: { search: search.use(MEMORY_TEXTS), phrases: search.use(MEMORY_PHRASES) },
  });

  return kit.feature({
    about: 'store, change and retire the facts you keep in memory.',
    operations: {
      'memory.remember': …, 'memory.edit': …, 'memory.retire': …, 'memory.restore': …,
      'memory.pin': …, 'memory.recall': …, 'memory.context': …, 'memory.forget': …,
      'memory.notices': …, 'memory.undo': …,
      'memory.move-topic': …, // NEW, memory
      'memory.list-unused': …, // NEW, memory
      'memory.list': …, // NEW, memory: the lists of the page, and its export
      'memory.list-citing': …, // NEW, memory: the facts that cite what you are about to forget
    },
    projections: [items, facts, usage /* NEW, memory */],
    inMemory: [labels /* NEW, memory: each gist and topic, for the index */],
    workers: [lapse],
  });
}

// apps/nixie: the wiring
const remembering = memory({
  isOwner,
  ownerName,

  // NEW, memory: each has a variable, such as NIXIE_MEMORY_INDEX_TOKENS. These are the defaults.
  pinnedCoreTokens: 2000,
  index: { tokens: 3000, openTopicItems: 25, topicPage: 200 }, // 0 tokens turns the index off
  triggers: { items: 3, minScore: 6.4, minSimilarity: 0.57 },
  tellsForgets: true, // tells the assistant which facts you forgot

  // NEW, memory: read ports, each owned by the feature or service that it names
  readLinksTo: notes.readLinksTo, // the notes that link to a fact
  readMomentsOf: moments.readLinksTo, // the moments that link to it
  readThreadModel: running.readThreadModel, // the model that wrote it
  describeSource, // the app's: "your message", "a reply", "a task's message", "a web_fetch result"
  writesOwnNotesOnly: tasked.writesOwnNotesOnly, // for the thread of a task
});

const remember = makeMemoryContext({
  includesThread: () => true,
  includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
  includesNews: (threadID) => threadID === CONVERSATION_THREAD_ID, // NEW, memory
  // NEW, memory: the actions worth a look for related facts. coding.start is NEW too, coding's
  relatedAfter: ['reminders.set', 'tasks.create', 'coding.start', 'skills.write', 'skills.edit'],
  nowMs,
  ownerName,
});

// apps/nixie: who may call what
const threads = ['conversation', 'tasks'];
({
  'memory.remember': ['you', ...threads], // the same for edit, retire, restore, pin and recall
  'memory.move-topic': ['you', ...threads], // NEW
  'memory.list-unused': ['you', ...threads], // NEW
  'memory.context': ['you', 'context'], // each turn's own read, which no model sees as a tool
  'memory.forget': ['you'], // the same for notices and undo
  'memory.list': ['you'], // NEW
  'memory.list-citing': ['you'], // NEW
});

// Memory needs no starter rule of its own. allow-reads covers its reads, and allow-undoable-changes
// covers its writes. consent.neverAsk holds memory.context, so only a deny keeps it from a turn.
```

## What changes from v1, and why

- **A fact cites any record nixie keeps, not only an event of the log.** `from` takes a message, a
  note, a photo or an action. Forgetting one version of a cited note leaves the citation whole.
- **The assistant may restore a fact.** It could already retire one, and you can undo either.
- **A new task reads memory and gets its tools, unless whoever starts it leaves them out.** In v1 a
  task had neither until it was given them. A task can still be limited to notes about the assistant
  itself.
- **Related facts come as context after the step, not inside another tool's result.** Reminders,
  tasks, coding jobs and skills then never know that memory exists, and a forget leaves no copy in
  their results.
- **You can correct a fact on the page.** v1 let you only pin, retire, restore and forget, so you
  had to ask the assistant to fix a word. The page is built to hold hundreds of facts, with search
  first.
- **One forget takes one fact or up to 100.** The set goes in one transaction, so no forget stops
  half way, and the "Finish the forget" button goes.
- **The page does what the host's memory commands did.** v1 has commands to show, edit, pin, retire,
  restore and forget a fact, and to forget everything in memory. The page now does all of these.
- **The page builds the export file from the lists it can already read.** No copy of your memory is
  then stored in nixie for a later forget to chase.
- **An unpinned fact is told apart from an ended one by its end time.** The assistant now hears
  "ended" for a pinned fact whose time ran out, also after nixie has retired it.
- **Three controls go:** which 3 facts a folded topic shows, the order of the index, and the "Keep"
  button of a notice. A folded topic always shows its 3 newest facts, the order had one value, and
  "Keep" left the fact as it was.

Everything else stays as in v1. These are easy to miss:

- A new fact needs a gist, a topic and at least one source.
- Two spellings of a topic that differ in case are one topic, in its first spelling. v2 stores lower
  case today.
- The limits the assistant sees are v1's, because the index is sized for them: a gist of 80
  characters, a topic of 40, 5 triggers of 60, and 100 facts in one recall. v2 has 200, 100, 10 of
  100, and 50 today.
- Restoring a fact whose end time has passed drops the end time. v2 refuses it today, and the page
  offers no way out.
- You can unpin a retired fact. v2 refuses it today, although the page shows the button.
- An edit keeps every source, and a merge keeps the sources of each merged fact.
- A trigger never brings up a pinned fact, a fact the thread still holds at that version, or one the
  thread has just written. Your name and the assistant's match nothing.
- The assistant reads with each fact its dates, whether it, a task or you wrote it, and its first 3
  sources by kind, such as "from your message and a web_fetch result". v2 gives only the writer.
- A recalled fact comes with its linked notes and its linked moments, so the assistant can open the
  talk behind a fact. A cited photo can be opened too.
- An older fact that was saved with a quote keeps showing it. The importer drops the quote today.

### What shouldn't come along

- **The memory proposals of an old release, and the versions that a purge wrote.** v1 itself writes
  neither any more. The facts they led to all come across.

## Choices only you can make

- **When does the page say that a fact is "from your own words"?** v1 says it when every source is a
  message of yours and the step that wrote the fact read nothing from outside. Otherwise it says
  "from outside content". **Pick:** let the sources alone decide. A fact that cites only your
  messages is from your own words, and one that cites an email isn't. You can check that by opening
  the sources, while what else a step had read shows nowhere.

## Operations

A change to a fact takes its `version`, and refuses with `STALE_VERSION` when an edit came first.
The inputs called `item` today become `itemID`.

```ts
interface NewFact {
  subject: 'owner' | 'shared' | 'self';
  text: string; // 2,000 characters, or 6,000 for 'self'
  gist: string; // one line of 1 to 80 characters, shown in the index
  topic: string; // one line of 1 to 40 characters. The first slash starts a sub-topic
  from: SubjectRef[]; // 1 to 20
  triggers?: string[]; // 5 at most, of 60 characters each
  until?: Time; // the fact ends then, and leaves search and turns
  isPinned?: boolean;
}

// memory.edit: the fields left out stay as they are, and from adds sources
type Edit = { itemID: string; version: number } & Partial<Omit<NewFact, 'isPinned'>> & {
  mergedItemIDs?: string[]; // NEW. 1 to 20, whose sources this fact takes over
};

// memory.recall: at most one of query, itemIDs, topic and topics. With none, the newest facts
interface Recall {
  query?: string;
  itemIDs?: string[];
  topic?: string; // NEW. Its gists, with its sub-topics, 200 a page
  topics?: true; // NEW. Every topic with its count
  subjects?: Subject[];
  includeRetired?: boolean;
  includeHistory?: boolean;
  limit?: number; // 100 at most, 20 when left out
  after?: string; // NEW. The next page of a list
}

// memory.move-topic, NEW
{ from: { topic: 'Places', subject: 'owner' }, to: { topic: 'Town', subject: 'owner' } }
{ items: ['mem_7k2p', 'mem_9f3c'], to: { topic: 'Town', subject: 'shared' } } // 200 at most
// => { kind: 'moved', active: 12, retired: 3 }

// memory.list-unused, NEW
{ days: 60 } // 1 to 3,650, with after for the next page
// => { items, sinceMs, after }, each item with its gist, topic, usage and neverFiredTriggers
//    neverFiredTriggers: the phrases that never brought it up. sinceMs: when the counts start

// memory.list, NEW
// 50 a page. A forgotten fact is a short ID and its times
{ state: 'active' | 'pinned' | 'ending' | 'retired' | 'forgotten', includeHistory?, after? }
// => { items, after, core: { items, tokens, budgetTokens } }

// memory.forget
// NEW as a list of 1 to 100, each as the page showed it, or { all: true } for everything
{ items: [{ itemID, version, state: 'retired' }] }
// => { kind: 'forgotten', itemIDs, mayLeaveQuotes? }

// memory.list-citing, NEW
{ subject: { type: 'threads.message', id } } // => { items: [{ itemID, shortID, gist }], count }
```

| Operation                            | Impact                | Its card                                                          | Refuses                                                                                                 |
| ------------------------------------ | --------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `memory.remember`                    | a change you can undo | the text, which you can edit, the gist, the topic and the sources | `UNKNOWN_SOURCE`, `TEXT_TOO_LONG`, `INVISIBLE_CHARACTER`, `UNTIL_PASSED`, `PINNED_CORE_FULL`            |
| `memory.edit`                        | a change you can undo | the new text, which you can edit, and each label that changes     | the same, and `NOT_FOUND`, `UNCHANGED`, `DAMAGED`                                                       |
| `memory.retire`, `memory.restore`    | a change you can undo | the fact's text                                                   | `NOT_ACTIVE` or `NOT_RETIRED`. A restored pinned fact must fit: `PINNED_CORE_FULL`                      |
| `memory.pin`                         | a change you can undo | the fact's text                                                   | `PINNED_CORE_FULL`, and `NOT_ACTIVE` for a pin alone                                                    |
| `memory.move-topic`                  | a change you can undo | both topics, how many facts move, and the gist of each            | `EMPTY_MOVE`, `SAME_TOPIC`, `TOPIC_TOO_LONG`, `NOT_FOUND`, `PINNED_SUBJECT_MOVE`, `INVISIBLE_CHARACTER` |
| `memory.forget`                      | can't be undone       | the page's own confirmation                                       | `STALE_ITEMS`, with the facts that changed, and nothing is forgotten                                    |
| the reads: recall, context and lists | none                  | none                                                              | recall names what it can't find in `missing`                                                            |

- A refusal for length says by how much the text is over.
- Each write names its fact and its new sources in `uses`. A later change to the fact withdraws the
  waiting card, and so does the fact's end.
- `memory.edit` leaves merged facts active. The assistant retires them after it.
- A move is one transaction and takes sub-topics and retired facts along. When it waited on a card,
  it leaves a fact that joined the topic after the card was made. Order the two by the fact's
  `changedSeq` and `tx.action.startedSeq`.
- A pinned fact can't change its subject. Unpin it first.
- A restore that drops a passed end time writes a version without it, then restores it, in one
  apply.
- `memory.recall` adds to a fact its linked moments and up to 25 linked notes, with how many dispute
  or replace it. The notes come only to a caller that may read them, which `readLinksTo` checks.
- With `includeHistory`, a fact has each past version, its earlier labels, and what replaced it.
- A recall that would be too long leaves out the last facts, and names their short IDs in `leftOut`.
  It never cuts a fact's text without saying so.
- A thread for which `writesOwnNotesOnly` is true gets `OWN_NOTES_ONLY` for any write that touches a
  fact whose subject isn't `self`, before or after the change, also when you approve it on a card.
- Each recalled fact has its usage: "came up 14 times (9 in searches, 5 by itself), last 3 days
  ago".

## What the assistant is told, and when

One context source reads `memory.context` for the thread, and its blocks come in this order:

1. **As a transcript opens:** every pinned fact in full, then the index.
2. **At a later turn:** the pins that changed, and the news.
3. **At any turn with text:** up to 3 facts whose triggers match it.
4. **After a step that changed something:** up to 3 related facts.

- **The index** groups unpinned active facts by subject, then topic, newest first. A topic with more
  than 25 facts opens folded. To fit `indexTokens`, fold the biggest open sub-topic, then the
  biggest topic, and then drop the smallest topics into a last line, "and 6 more topics with 11
  items".
- **News** is what changed since the thread was last told, in any other thread, on the page or by an
  end time. Two changes to one fact give one line. A forgotten fact gives its short ID alone, unless
  `tellsForgets` is off. Pins are left out, because their own block tells of them.
- **A related lookup** happens when `query.changed` holds an operation in `relatedAfter`. It
  searches by that action's content, with the floors of the triggers. It gives nothing to a thread
  without memory. When it fails, or takes over the 3 seconds that the agent allows, the model hears
  nothing and the operator's log gets one line.
- **A new task** gets the pinned facts, the index and the facts whose triggers match its brief.
  nixie never searches memory with the brief, because the task can search when it wants to.
- **An ended pin** still has its pin, and its current version has an `until_ms` at or before now.
  Read both for each pin the thread was told of, never from the list of active pins, because the
  lapse worker has often retired the fact by then. Any other lost pin reads as unpinned.

The thread remembers what it was told as shown items, so nothing needs a table:

```ts
shownItems: [
  'memory:5c1e…@4', // a fact, at the version it was shown
  'memory-pinned:all@0', // as today, with one per pin
  'memory-news:all@48213', // NEW. Told of every change up to this place in the log
];

// The distribution passes this to the tool surface beside the one of skills, so a fact that the
// thread recalled or has just written counts as shown.
listShownItems: remembering.listShownItems, // NEW, memory
```

News finds a forgotten fact with `tx.readIsErased(item, toldSeq)`, and asks only when
`tx.readLastForgetSeq()` is past `toldSeq`.

## Events and tables

```ts
// memory.item-written, -edited, -retired, -restored and -flagged, as today
payload: { text, gist, topic, triggers, subject, untilMs, sources }, // sealed, with an import's quote
clear: {
  memory: {
    subject, untilMs, byOwner, lapse,
    provenance, // 'owner' when you wrote it, or when every source is a message of yours
    threadID, model, // NEW
  },
},
references: [{ role: 'cites', target: source }], // forgetting a source leaves the fact

// memory.surfaced, NEW: one event for each fact shown, and it holds no words
subject: item,
clear: {
  reason: 'search' | 'trigger' | 'related' | 'named', // named: recalled by its ID
  trigger: { version, place }, // which phrase of which version brought it up, or null
},

interface MemoryUsageRow { // memory_usage, NEW
  item_id: string;
  searches: number;
  triggers: number;
  related: number;
  named: number;
  last_at_ms: number | null; // by any reason but named
}
```

- `memory.recall` and `memory.context` declare `recordsUse: ['memory.surfaced']`, so they stay
  reads. The index, a topic's page and `memory.list` record nothing.
- `threadID` tells a task's change from the assistant's, and gives the news.
- `memory.list-unused` leaves out pinned facts. It gives those that never came up first, then those
  that last came up longest ago.
- The gists and topics stay out of the tables. The in-memory projection reads them from the sealed
  events at the start, and drops a fact when it is forgotten.

## The page

The page opens with the pinned facts and how full the pinned space is, a search box, what is new
this week, and the topics with their counts. It keeps its size as memory grows.

- A search finds facts by words or meaning. Notes about the assistant have a list of their own, and
  so do the facts ending this month, the unused, the retired and the forgotten.
- An open fact shows its text to type over, and each version with its date, the words that changed,
  its sources opened to their words, a cited photo, and who wrote it: you, the assistant or a named
  task, and with which model. You can also set its end, pin it, retire it or forget it.
- When you tick several facts, you can move, retire, restore or forget them. Retiring and restoring
  send one action for each fact, so one that fails leaves the rest done. Moving and forgetting are
  all or nothing.
- "Forget everything" asks once more, says how many facts go, and says that only a backup can bring
  them back.
- **Export** reads every state page by page, with its history, and saves one JSON file from the
  browser. Locking the browser stops it, and a half-read export saves nothing.
- Under a turn, a notice such as "Remembered 2 things" opens to each fact's text and end time, with
  "Undo", "Retire" and "Open in memory". Undoing a new fact retires it. An entry already dealt with
  says so, such as "Undone" or "Changed since".
- When you forget something that facts cite, `describeForget` says "2 memories cite it, and stay:"
  and gives their gists.

## When something interrupts

| What happens                  | What memory does                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| You forget a fact             | Its versions and usage go, its cards are withdrawn, and the results and blocks that showed it are erased. Text the model wrote stays |
| You forget a source           | The fact stays, and shows that source as forgotten                                                                                   |
| All of nixie is paused        | Facts still end on time, because the lapse worker has `runsWhileHeld`                                                                |
| nixie stops half way          | Each write is one transaction, and nothing leaves nixie, so there is nothing to resume                                               |
| Search by meaning isn't ready | Search uses words alone, and the result says so                                                                                      |
| The same request comes twice  | It writes once, under the action's key                                                                                               |
| A pinned fact can't be read   | The assistant hears its short ID and that its words can't be read. You can still forget it                                           |

## How it's built

Built today: the first ten operations, the pinned block with its changes, triggers, the lapse
worker, search by words and meaning, undo, and a page that only searches.

1. Fix what is wrong today: the ended pin, the restore, the unpin, the limits, the required fields
   and the spelling of topics.
2. Add merges, `memory.move-topic`, and the topics and pages of `memory.recall`.
3. Add the index, news, shown items, the settings, the writer and sources on each line, and an
   import's quotes.
4. Add usage, `memory.list-unused` and related facts.
5. Add `memory.list`, `memory.list-citing`, the forget of many, and the page.
6. Wire the notes, the moments and `writesOwnNotesOnly` once the notebook, moments and tasks give
   their ports.

These v1 tests, all under `modules/memory/src/`, hold the behaviour to carry over:

- `index-block/`: `pick-shrink`, `read-index` and `render-index-block`
- `retopic/`: `build-retopic-plan` and `write-retopic`
- `usage/`: `collect-memory-usage`, `collect-usage-list` and `format-usage-line`
- `turn/`: `read-turn-memory` and `build-push-exclusions`
- `related/read-related-items`, `recall/build-recall-tool`, `tool/build-edit-tool`,
  `memory/build-memory-change-kind`, `memory/write-restoration`, `memory/read-memory-export` and
  `forget/run-forget-retired`

Two journeys have v1 tests in `apps/server/e2e/`: `runtime-memory-consolidation-example.test.ts` and
`journey-memory-approval.browser.test.ts`.

For the ended pin, extend the ended-pin test in `make-memory-context.test.ts`: let the lapse worker
retire the fact before the second read, and expect "Ended".

Check these in a running nixie with `bun verify`, and add each to the memory map of the `verify`
skill:

- The assistant saves a fact, you correct it on the page, and the next turn hears of the correction.
- You move, retire and forget several facts, and the export holds what is left.
- A pinned fact runs out, and the next turn hears that it ended.
- You set a reminder, and the next request holds a related fact.
