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
  sourceIDs: [{ type: 'threads.message', id: messageID }], // the model writes msg_ad3a
});
// => { kind: 'written', itemID, shortID: 'mem_7k2p', version: 1, wordsVersion: 1 }

// modules/memory
export function memory(options: MemoryOptions) {
  const kit = defineFeature<MemoryTables>()({
    name: 'memory',
    subjects: { item: { shortIDPrefix: 'mem', forget: 'plain' } },
    migrations: [...items.migrations, ...MEMORY_MIGRATIONS],
    uses: { search: search.use(MEMORY_TEXTS), phrases: search.use(MEMORY_PHRASES) },
  });

  const feature = kit.feature({
    about: 'store, change and retire the facts you keep in memory.',
    operations: {
      'memory.remember': …, 'memory.edit': …, 'memory.retire': …, 'memory.restore': …,
      'memory.pin': …, 'memory.recall': …, 'memory.context': …, 'memory.forget': …,
      'memory.notices': …, 'memory.undo': …,
      'memory.move-topic': …, // NEW, memory
      'memory.list-unused': …, // NEW, memory
      'memory.list': …, // NEW, memory: the lists of the page, and its export
      'memory.list-citing': …, // NEW, memory: the facts that cite what you are about to forget
      'memory.read-versions': …, // NEW, memory: the facts under a turn, as they were then
    },
    projections: [items, facts, usage /* NEW, memory */, held /* NEW, memory */],
    inMemory: [labels /* NEW, memory: each gist and topic, for the index */],
    workers: [lapse],
  });

  return { feature, describeItem, itemSearch, readGist }; // the ports other features read, below
}
```

## What changes from v1, and why

- **A fact cites any record nixie keeps, not only an event of the log.** `sourceIDs` takes a
  message, a note, a photo or an action. Forgetting one version of a cited note leaves the citation
  whole.
- **A new task reads memory, unless whoever starts it leaves memory out.** In v1 a task had none
  until it was given it. As in v1, a task with a list of tools gets those that read memory by
  itself, and one that writes only when the list names it. A task still writes facts about the
  assistant only when you allow that for the task.
- **Related facts come as context after the step, not inside another tool's result.** Reminders,
  tasks, coding jobs and skills then never know that memory exists, and a forget leaves no copy in
  their results.
- **The page and the reset command forget each fact in a transaction of its own,** because nixie
  answers nothing while a transaction runs. No fact is ever half forgotten, so there is no "Finish
  the forget" button.
- **The assistant can restore a retired fact.** In v1 only you can. This was asked for.
- **The page also changes facts.** You can show, edit, pin, retire, restore and forget a fact there,
  and forget everything in memory. The [host's memory commands](#the-commands-on-the-host) stay.
- **The page builds the export file from the lists it can already read.** nixie stores what an
  operation answers with its action, so an export from the server would leave a copy of your memory
  for a later forget to chase. [Moments](./moments.md) have an export of their own, so v1's one file
  becomes two.
- **A rule tells facts about you from the assistant's notes by an effect, not by an argument.** The
  rule then also holds for a move, which can touch two subjects at once.

You lose these:

- **The phrases that never brought a fact up.** The search that all features share gives the fact
  and never the phrase that matched. nixie still counts how often each fact came up by itself.
- **Three controls:** which 3 facts a folded topic shows, the order of the index, and the "Keep"
  button of a notice. A folded topic always shows its 3 newest facts, the order had one value, and
  "Keep" left the fact as it was.

These are additions:

- The page also lists the facts that are new this week, that end within 30 days or that never came
  up, and it opens a topic. You can move, retire, restore or forget several facts at once. v1's page
  lists the active, the retired and the forgotten facts, and finds one by a search.
- You can correct a fact on the page, where v1 let you only pin, retire, restore and forget. This
  was asked for.

Everything else stays as in v1. These are easy to miss:

- A new fact needs a gist, a topic and at least one source.
- Two spellings of a topic that differ in case are one topic, in its first spelling. v2 stores lower
  case today.
- The limits the assistant sees are v1's, because the index is sized for them: a gist of 80
  characters, a topic of 40, 5 triggers of 60, and 100 facts in one recall. v2 has 200, 100, 10 of
  100, and 50 today.

- A pinned fact whose time ran out reads as unpinned, and the news says that it lapsed.
- Restoring a fact whose end time has passed drops the end time. v2 refuses it today, and the page
  offers no way out.
- You can unpin a retired fact. v2 refuses it today, although the page shows the button.
- An edit keeps every source, and a merge keeps the sources of each merged fact.
- nixie puts the words of each fact between two marked tags, as v1 does, and calls a fact your own
  words by the same two checks as v1: every source is a message of yours, and nothing that came in
  as the turn began was anybody else's.
- A trigger never brings up a pinned fact, a fact the thread still holds at that version, or one the
  thread has just written. Your name and the assistant's match nothing.
- The assistant reads with each fact its dates, whether it, a task or you wrote it, and the kinds of
  its first 3 sources, such as "from a message and a web_fetch result". v2 gives only the writer.
- A recalled fact comes with its linked notes and its linked moments, so the assistant can open the
  talk behind a fact. A cited photo can be opened too.
- An older fact that was saved with a quote keeps showing it until its text changes. The importer
  drops the quote today.

### What shouldn't come along

- **The memory proposals of an old release, and the versions that a purge wrote.** v1 itself writes
  neither any more. The facts they led to all come across.

## How the app wires it

```ts
const remembering = memory({
  isOwner,
  ownerName,

  // NEW, memory: from the settings file
  pinnedCoreTokens: env.NIXIE_MEMORY_PINNED_CORE_TOKENS,
  index, // tokens, openTopicItems and topicPage
  triggers, // items, minScore and minSimilarity

  // NEW, memory: read ports, each owned by the feature or service that it names
  readLinksTo: notes.readLinksTo, // the notes that link to a fact
  countLinksTo: notes.countLinksTo, // how many dispute or replace it, for a turn's context
  readMomentsOf: moments.readLinksTo, // the moments that link to it
  readThreadModel: running.readThreadModel, // the model that wrote it
  // The app's words for another feature's record, by (action, subject). The notebook takes the same
  // port, and its page has the type.
  describeRecord, // (wired, action, subject) => words or null. action is null on a card
  // Whether a source is a message of yours that the asking thread or your conversation holds
  probeOwnMessage: (wired, action, messageID) => boolean,
  // Whether a message of yours began the asking turn, with nobody else's beside it, as below
  probeOwnTurn: (wired, action) => boolean,
  readTranscript: running.readTranscript, // built: where the thread's transcript opened
  // built: whether a thread may write a `self` fact. The conversation always may
  readOwnNotesGrant: tasked.readOwnNotesGrant,
});

const remember = makeMemoryContext({
  includesThread: () => true,
  includesStatus: (threadID) => threadID === CONVERSATION_THREAD_ID,
  includesNews: (threadID) => threadID === CONVERSATION_THREAD_ID, // NEW, memory
  // NEW, memory: the actions worth a look for related facts. coding.start is NEW too, coding's
  relatedAfter: ['reminders.set', 'tasks.create', 'coding.start', 'skills.write', 'skills.edit'],
  conversationThreadID: CONVERSATION_THREAD_ID, // names the thread of a change in the news
  nowMs,
  ownerName,
});

// NEW, memory: what moments takes. Neither records that a fact was surfaced
remembering.describeItem; // (wired, action, item) => the fact's text, or null unless you ask
remembering.itemSearch; // { encode(query), read(wired, query, encoded) } => up to 10 facts, by words and by meaning

// NEW, memory: what the app's describeRecord takes, for a note that links to a fact
remembering.readGist; // (wired, action or null, item) => its gist, or null when the action may not recall it

// Who may call what
const threads = ['conversation', 'tasks'];
({
  'memory.remember': ['you', ...threads],
  'memory.recall': ['you', ...threads, 'host'], // the same for edit, retire, restore and pin. NEW: 'host'
  'memory.move-topic': ['you', ...threads], // NEW
  'memory.list-unused': ['you', ...threads], // NEW
  'memory.context': ['you', 'context'], // each turn's own read, which no model sees as a tool
  'memory.forget': ['you', 'host'], // NEW: 'host', for its commands
  'memory.notices': ['you'], // the same for undo
  'memory.list': ['you'], // NEW
  'memory.list-citing': ['you'], // NEW
  'memory.read-versions': ['you'], // NEW
});

// allow-reads covers the reads, and allow-undoable-changes covers the writes. A forget from the host
// has a starter rule of its own, allow-host-memory. consent.neverAsk holds memory.context, so only a deny keeps it from a turn.
```

For `probeOwnTurn`, the app reads two things that are built. `readToolUses` gives the place in the
log where the open turn began, as `turn.startedSeq`. The thread's record gives each message with its
place and its speaker. The app reads the record from the assistant's last own message before
`turn.startedSeq` up to now. The answer is yes when every message in that stretch is yours, and at
least one of them came before the turn began.

An action that began before the open turn gets no, because an earlier turn asked for it. So a fact
whose card you approve after its turn ended doesn't count as your own words. A fact that a script
saves never does, because a script can outlive its turn, and no read says when it began.

Two things that a turn can take in beside a message of yours are missed:

- a message of somebody else's that arrived while the turn before was still working;
- a late result or the end of a script, because the record leaves both out.

### The settings

These stay in the settings file that [deployment](./deployment.md#images-and-settings) describes,
with v1's meaning and v1's defaults:

```yaml
memory_pinned_core_tokens: 2000 # the most that the pinned facts take
memory_index_tokens: 3000 # 0 leaves the index out. Any other value is 3000 or more
memory_index_open_topic_items: 25 # a topic with more opens folded
memory_index_topic_page: 200 # how many gists one page of a topic holds
memory_trigger_items: 3 # the most facts that a turn's text brings up, 20 at most
memory_trigger_min_score: 6.4 # the least score by words
memory_trigger_min_similarity: 0.57 # the least likeness by meaning
```

### The commands on the host

Each asks the running nixie through the same call as the other
[host commands](./deployment.md#the-host-commands), and does what the page's button does, as the
host's own actor. The rules judge it, and the activity shows it. One starter rule,
`allow-host-memory`, allows a forget from the host, because a forget can't be undone.

| Command                                                      | Does                                       |
| ------------------------------------------------------------ | ------------------------------------------ |
| `nixie memory-show <item ID>`                                | prints the fact with its history, as JSON  |
| `nixie memory-edit <item ID>@<version> --text <text>`        | changes the text                           |
| `nixie memory-retire <item ID>@<version>`                    | retires the fact                           |
| `nixie memory-restore <item ID>@<version>`                   | restores the fact                          |
| `nixie memory-forget <item ID>@<version>`                    | forgets the fact                           |
| `nixie memory-pin <item ID>`, `nixie memory-unpin <item ID>` | pins or unpins the fact                    |
| `nixie reset --only memories --yes`                          | forgets every fact, and keeps all the rest |

Without `--yes`, the last one says what goes and does nothing.

## Operations

A change to a fact takes its `version`, and refuses with `{ kind: 'stale' }` when an edit came
first. Built refusals say `code` in capitals, and change to `kind`. An input that is called `item`
in the code becomes `itemID`.

```ts
interface NewFact {
  subject: 'owner' | 'shared' | 'self';
  text: string; // 2,000 characters, or 6,000 for 'self'
  gist: string; // one line of 1 to 80 characters, shown in the index
  topic: string; // one line of 1 to 40 characters. The first slash starts a sub-topic
  sourceIDs: SubjectRef[]; // 1 to 20
  triggers?: string[]; // 5 at most, of 60 characters each
  until?: Time; // the fact ends then, and leaves search and turns
  isPinned?: boolean;
}

// memory.edit: the fields left out stay as they are, and sourceIDs adds sources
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
  limit?: number; // 100 at most. Left out: 20, or every fact that itemIDs names
  after?: string; // NEW. The next page of a list
}

// => { kind: 'recalled', items, missing, leftOut?, searchMode?, fallback?, after }
//    { kind: 'topic', lines: { itemID, shortID, version, gist, topic, subject, isPinned }[], total, after }
//    { kind: 'topics', topics: { topic, subject, count }[], total, after }
// Each item has its version, wordsVersion, writtenBy, threadID, model, usage and sources.

// memory.move-topic, NEW
{ from: { topic: 'Places', subject: 'owner' }, to: { topic: 'Town', subject: 'owner' } }
{ items: ['mem_7k2p', 'mem_9f3c'], to: { topic: 'Town', subject: 'shared' } } // 200 at most
// => { kind: 'moved', active: 12, retired: 3 }

// memory.list-unused, NEW
{ days: 60 } // 1 to 3,650, with after for the next page
// => { items, total, sinceMs, after }, each item with its version, gist, topic and usage
//    sinceMs: when the counts start

// memory.list, NEW
// 50 a page, newest first. A forgotten fact is a short ID and its times
{
  state: 'active' | 'pinned' | 'retired' | 'forgotten'
    | 'new' // active, and first saved in the last 7 days
    | 'ending'; // active, and ends in the next 30 days, soonest first
  includeHistory?: boolean;
  after?: string;
}
// => { items, total, after, core: { items, tokens, budgetTokens } }
//    An item is { kind: 'item', item }, or its ID and times as { kind: 'forgotten' } or, when its
//    words can't be read, { kind: 'damaged' }, which the page still offers to forget

// memory.forget
// NEW as a list of 1 to 100, each as the page showed it, in one transaction
{ items: [{ itemID, version, state: 'retired' }] }
// => { kind: 'forgotten', itemIDs, mayLeaveQuotes? }

// Forget every fact in one call for older clients.
{ all: true }
// => { kind: 'forgotten', itemIDs, mayLeaveQuotes? }

// NEW: forgets the oldest fact. The caller asks again until left.items is 0, with the startedAtMs of
// the first answer, so a fact with a later time is kept. The first call passes null
{ all: true, startedAtMs }
// => { kind: 'forgotten', itemIDs, left: { items, startedAtMs }, mayLeaveQuotes? }

// memory.list-citing, NEW
{ subject: { type: 'threads.message', id } } // => { items: [{ itemID, shortID, gist }], count }

// memory.read-versions, NEW
{ versions: [{ itemID, version: 4 }], threadID, untilMs } // 100 at most. untilMs: the turn's end
// => { versions: [{ itemID, shortID, version, text, score }] } // text is null once forgotten. score is
//    how well the fact matched by words when that turn was shown it, or null when no search by words
//    brought it

// memory.context, beside the threadID, text, given and told of today
{
  opens: boolean; // NEW. A transcript opens, so give the index
  toldSeq?: number; // NEW. The place of the last memory-news item. Left out: give no news
  relatedTo?: string; // NEW. What the step's changes said. A secret input, as text is
}
// => beside what it gives today
{
  // NEW. A folded topic gives the gists of its 3 newest facts alone
  // and, when it is folded whole, its sub-topics. Each has its count and its newest fact's itemID,
  // so a forget finds each copy of the name
  index: { subject, topic, count, isFolded, gists: { itemID, shortID, gist }[], subTopics? }[];
  indexLeftOut: { topics: number; items: number }; // NEW
  // NEW. untilMs is the fact's end time, which the line of a lapsed fact names
  news: { itemID, shortID, change, wordsVersion, text: string | null, untilMs, by, threadID }[];
  seq: number; // NEW. The next toldSeq: the place of the last change to memory, or the last forget
  related: RecalledItem[]; // NEW
}
```

| Operation                            | Impact                | Its card                                                          | Refuses                                                                                                 |
| ------------------------------------ | --------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `memory.remember`                    | a change you can undo | the text, which you can edit, the gist, the topic and the sources | `unknown-source`, `text-too-long`, `invisible-character`, `until-passed`, `pinned-full`                 |
| `memory.edit`                        | a change you can undo | the new text, which you can edit, and each label that changes     | the same, and `not-found`, `unchanged`, `damaged`                                                       |
| `memory.retire`, `memory.restore`    | a change you can undo | the fact's text                                                   | `not-active` or `not-retired`. A restored pinned fact must fit: `pinned-full`                           |
| `memory.pin`                         | a change you can undo | the fact's text                                                   | `pinned-full`, and `not-active` for a pin alone                                                         |
| `memory.move-topic`                  | a change you can undo | both topics, how many facts move, and the gist of each            | `empty-move`, `same-topic`, `topic-too-long`, `not-found`, `pinned-subject-move`, `invisible-character` |
| `memory.forget`                      | can't be undone       | the page's own confirmation                                       | `stale-items`, with the facts that changed, and nothing is forgotten                                    |
| the reads: recall, context and lists | none                  | none                                                              | recall names what it can't find in `missing`                                                            |

- A refusal for length says by how much the text is over.
- Each write names its fact and its new sources in `uses`. A later change to the fact withdraws the
  waiting card, and so does the fact's end.
- `memory.edit` leaves merged facts active. The assistant retires them after it.
- Each write reports as effects its own name and the subject of each fact it touches:
  `memory.change-owner`, `memory.change-shared` or `memory.change-self`. `impact` reads the subject
  from the fact. A rule can then allow edits, and still ask about those of the assistant itself. The
  undo of an edit reports the subject that the fact goes back to as well.
- `sourceIDs` counts as content, like the text, so no rule pins it, because a rule can't pin a list.
- A write names each source in its `uses`. So "allow from now on" on a card covers later facts from
  the same sources alone, and the card shows those sources beside the offer. To allow more, such as
  every fact under a topic, write the rule yourself.
- A rule reads the topic as the assistant wrote it. nixie then files the fact under the spelling
  that a fact already has.
- An ask or a deny catches the topic in any capitals, one that no fact has yet too. An allow covers
  only the spelling it holds, so write it as memory shows the topic. A condition compares capitals
  exactly in every rule, and the rule shows no problem, because a topic may hold any capital. To
  catch each spelling, write `args.topic.lowerAscii() == 'health'`.
- A move is one transaction and takes sub-topics and retired facts along. When it waited on a card,
  it leaves a fact that joined the topic after the card was made. Order the two by the fact's
  `changedSeq` and `tx.action.startedSeq`.
- A move gives one notice, such as "Moved 15 facts from Places to Town", with no undo. Move the
  facts back by hand.
- A pinned fact can't change its subject. Unpin it first.
- A restore that drops a passed end time writes a version without it, then restores it, in one
  apply.
- `memory.recall` adds to a fact up to 25 linked moments and up to 25 linked notes, each with its
  title, and how many notes dispute or replace the fact. Each kind comes with its total, and only to
  a caller that may read it, which `readMomentsOf` and `readLinksTo` check.
- With `includeHistory`, a fact has each past version, its earlier labels, and what replaced it. It
  also has each time the fact was retired, restored or ended by its end time.
- A fact's edit date is the last edit of its text or its end time. That date and your approval of
  the words both stay when a fact moves to another topic, or when a restore drops a passed end time.
- A recall that would be too long leaves out the last facts, and names their short IDs in `leftOut`.
  It never cuts a fact's text without saying so.
- A task with memory writes facts about you and about you both under your rules. For a write that
  touches a `self` fact, before or after the change, it gets `own-notes-not-allowed` unless
  `readOwnNotesGrant` is true for its thread. That holds even when you approve the write on a card.
  With no `readOwnNotesGrant` port, every task is refused.
- Each recalled fact has its usage: "came up 14 times (9 in searches, 5 by itself), last 3 days
  ago".

## What the assistant is told, and when

One context source reads `memory.context` for the thread, and its blocks come in this order:

1. **As a transcript opens:** every pinned fact in full, then the index.
2. **At a later turn:** the pins that changed, and the news.
3. **At any turn with text:** up to 3 facts whose triggers match it.
4. **After a step that changed something:** up to 3 related facts.

- **Each fact's words stand between two tags,** as in v1. The tags carry a fresh random ID, so the
  words can't close them. The line after it gives the short ID, the version, the dates, who wrote
  the fact and what it cites. A quote has two tags of its own. The facts stand under the headings
  "About Robin", "Between you and Robin" and "About yourself, in your own words", with your
  configured name:

  ```text
  About Robin:
  - <memory-text fence="…">
  The library opens at ten on Sundays.
  </memory-text fence="…">
    mem_7k2p v2 · 3 May · you noted it · from a message
  ```

  The line ends with "Robin approved" when you approved the words on a card. When a trigger or a
  related lookup brings in a fact, the number of notes that dispute or replace it comes after its
  words, such as "(disputed by 1 note · superseded by 2 notes)".

- **`memory.recall` marks what it returns as text from outside,** as in v1, so the agent marks it
  off like a web page.
- **The index** groups unpinned active facts by subject, then topic, newest first. A topic with more
  than 25 facts opens folded. To fit `index.tokens`, fold the biggest open sub-topic, then the
  biggest topic, and then drop the smallest topics into a last line, "and 6 more topics with 11
  items".
- **News** is what changed since the thread was last told, in any other thread, on the page or by an
  end time. Two changes to one fact give one line. It names every change. A fact whose time ran out
  gives "Lapsed from memory", with its end time and its words. A forgotten fact gives a line such as
  "Robin forgot memory mem_4f2k", with your configured name. Pins are left out, because their own
  block tells of them.
- **A new gist, topic, trigger or subject alone** gives no news, and doesn't show a fact or a pin
  again. The page and the next index show it. A move of 200 facts then costs the assistant nothing.
- **A related lookup** happens when `query.changed` holds an operation in `relatedAfter`. It
  searches by that action's content, with the floors of the triggers. It gives nothing to a thread
  without memory. When it fails, or takes over the 3 seconds that the agent allows, the model hears
  nothing and the operator's log gets one line.
- **A new task** gets the pinned facts, the index and the facts whose triggers match its brief.
  nixie never searches memory with the brief, because the task can search when it wants to.
- **A pin that is gone** reads as "Unpinned" with its short ID, whether you unpinned the fact, it
  was retired or its time ran out.

The thread remembers what it was told as shown items:

```ts
shownItems: [
  'memory:5c1e…@4', // a fact, at the version that last changed its words or its end time
  'memory-pinned:all@0', // as today, with one per pin
  'memory-news:all@48213', // NEW. Told of every memory change up to this place in the log
];

// The distribution passes this to the tool surface beside the one of skills, so a turn lists the
// facts that its tools recalled or wrote.
listShownItems: remembering.listShownItems, // NEW, memory
```

`memory.context` also leaves out what the thread's own tools showed it, and needs nothing new from
the agent for that:

```ts
const transcript = await options.readTranscript(tx.wired, tx.action); // { id, openedSeq }

// memory_held, NEW: the newest version of each fact that a thread recalled or wrote, and its place
const held = input.opens
  ? [] // a transcript that opens carries no earlier result
  : await readHeld(tx, input.threadID, { afterSeq: transcript?.openedSeq ?? 0 });
```

A summary, a fresh start or a forget opens a new transcript, so what it dropped can come up again. A
fact that a script recalled isn't held, because the model may never have read it.

News finds a forgotten fact with `tx.readIsErased(item, toldSeq)`, and asks only when
`tx.readLastForgetSeq()` is past `toldSeq`.

## Events and tables

```ts
// memory.item-written, -edited, -retired, -restored and -flagged, as today
payload: { text, gist, topic, triggers, subject, untilMs, sources }, // sealed, with any v1 quote
clear: {
  memory: {
    subject, untilMs, byOwner, lapse,
    // 'owner' when you wrote it, or when it passes v1's two checks. nixie judges an edit and a merge
    // again, over all the sources that the fact then has
    provenance,
    threadID, model, // NEW
    wordsVersion, // NEW. The last version that changed the text or the end time
    editedVersion, // the version of the last edit, when a restore dropped an end time after it
    isApproved, // true when you approved the words on a card
  },
},
references: [{ role: 'cites', target: source }], // forgetting a source leaves the fact

// memory.surfaced, NEW: one event for each fact shown, and it holds no words
subject: item,
clear: {
  reason: 'search' | 'trigger' | 'related' | 'named', // named: recalled by its ID
  version,
  threadID, // for memory_held, and null for a recall inside a script
  score, // how well it matched, or null. The page shows it under the turn
},

interface MemoryChangeRow { // memory_changes, NEW, in place of memory_notices
  change_id: string;
  item_id: string;
  seq: number;
  made_by: 'owner' | 'assistant' | 'end-time';
  thread_id: string | null;
  move_id: string | null; // the action of the move, which gives one notice
  is_news: 0 | 1; // 0 for a change of labels alone
}

interface MemoryCitationRow { // memory_citations, NEW: finds the facts that cite a record
  item_id: string;
  version: number;
  source_type: string;
  source_id: string;
}

interface MemoryUsageRow { // memory_usage, NEW
  item_id: string;
  searches: number;
  triggers: number;
  related: number;
  named: number;
  first_at_ms: number; // gives memory.list-unused its sinceMs
  last_at_ms: number | null; // by any reason but named
}

interface MemoryScoreRow { // memory_scores, NEW: gives memory.read-versions its score
  seq: number; // the place of the memory.surfaced event
  thread_id: string;
  item_id: string;
  words_version: number;
  at_ms: number;
  score: number | null; // null when no search by words brought the fact
}
```

- `memory.recall` and `memory.context` declare `recordsUse: ['memory.surfaced']`, so they stay
  reads. The index, a topic's page and `memory.list` record nothing, and neither does any recall
  that you make, which `isOwner(tx.action.actor)` tells.
- `threadID` tells a task's change from the assistant's, and gives the news.
- `memory.list-unused` leaves out pinned facts, and facts saved within its `days`. It gives those
  that never came up first, then those that last came up longest ago.
- The notice of a move reads both topics from the record of the move's action, because the tables
  hold no words. When you forget a fact that moved, the notice names no topic.
- An operation that answers with gists or sources opens the sealed event of each fact it names, so a
  forget of the fact finds and erases that answer.
- The gists and topics stay out of the tables. The in-memory projection reads them from the sealed
  events at the start, and drops a fact when it is forgotten.

## The page

The page opens with the pinned facts and how full the pinned space is, a search box, what is new
this week, and the topics with their counts. The topics come from `memory.recall`, and the rest from
`memory.list`. The page keeps its size as memory grows.

- A search finds facts by words or meaning. Notes about the assistant have a list of their own, and
  so do the facts that end within 30 days, the unused, the retired and the forgotten.
- An open fact shows its text to type over, and each version with its date, the words that changed,
  its sources opened to their words, a cited photo, and who wrote it: you, the assistant or a named
  task, and with which model. You can also set its end, pin it, retire it or forget it.
- When you tick several facts, you can move, retire, restore or forget them. Moving is all or
  nothing. The others send one action for each fact, so a failure undoes none of those before it.
- "Forget everything" asks once more, says how many facts go, and says that only a backup can bring
  them back. It keeps facts with a time later than the first forget. A fact saved in that same
  millisecond or after the clock moves back can still go.
- While a forget runs, the page shows how many went and at most how many remain. It says to keep it
  open, because leaving it stops the forget. After a stop, the page says how many are left, and
  names each one you had ticked.
- **Export** reads every state page by page, with its history, and saves one JSON file from the
  browser. Locking the browser stops it, and a half-read export saves nothing.
- Under a turn, a notice such as "Remembered 2 things" opens to each fact's text and end time, with
  "Undo", "Retire" and "Open in memory". Undoing a new fact retires it. An entry already dealt with
  says so, such as "Undone" or "Changed since". The conversation and a task's page each show the
  changes of their own thread, as in v1, because `memory.notices` takes a `threadID` and names the
  thread of each change.
- A turn lists the memories it was shown, each with its short ID, its first line and its score by
  words, with two decimals. "–" stands for a fact that no search by words brought, such as a pinned
  fact or one found by meaning alone. Each opens to the whole text as it was then. `agent.turns`
  gives the IDs and the versions, and `memory.read-versions` gives the words and the score.
- When you forget something that facts cite, `describeForget` says "2 memories cite it, and stay:"
  and gives their gists.

## When something interrupts

| What happens                  | What memory does                                                                                                                     |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| You forget a fact             | Its versions and usage go, its cards are withdrawn, and the results and blocks that showed it are erased. Text the model wrote stays |
| You forget a source           | The fact stays, and shows that source as forgotten                                                                                   |
| All of nixie is paused        | Facts still end on time, because the lapse worker has `runsWhileHeld`                                                                |
| nixie stops half way          | Each write is one transaction, and nothing leaves nixie, so there is nothing to resume                                               |
| A forget of many stops        | The facts that went stay gone, and the rest stay whole until you forget again                                                        |
| Search by meaning isn't ready | Search uses words alone, and the result says so                                                                                      |
| The same request comes twice  | It writes once, under the action's key                                                                                               |
| A pinned fact can't be read   | The assistant hears its short ID and that its words can't be read. You can still forget it                                           |

## How it's built

Built today: the first ten operations, the pinned block with its changes, triggers, the lapse
worker, search by words and meaning, undo, the refusal of a task's write to a `self` fact through
`readOwnNotesGrant`, and a page that only searches.

1. Change what is built: the pin that ran out, the restore, the unpin, the limits, the required
   fields, the spelling of topics, and the refusals.
2. Add merges, `memory.move-topic`, and the topics and pages of `memory.recall`.
3. Add the index, news, shown items, `memory_held`, the settings, the writer and sources on each
   line, the tags, the two checks, and an import's quotes.
4. Add usage, `memory.list-unused` and related facts.
5. Add `memory.list`, `memory.list-citing`, `memory.read-versions`, the forget of many, and the
   page.
6. Add the settings, and the commands on the host.
7. Wire the linked notes to the notebook's port and the linked moments to the port of moments.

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

For a pin that ran out, extend its test in `make-memory-context.test.ts`: let the lapse worker
retire the fact before the second read, and expect "Unpinned" in the block of pins and "Lapsed from
memory" in the news.

Check these in a running nixie with `bun verify`, and add each to the memory map of the `verify`
skill:

- The assistant saves a fact, you correct it on the page, and the next turn hears of the correction.
- You move, retire and forget several facts, and the export holds what is left.
- A pinned fact runs out, and the next turn hears that it is unpinned and lapsed.
- You set a reminder, and the next request holds a related fact.
