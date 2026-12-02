# Memory in context

Memory reaches the conversation unasked: the pinned core and the memory index open each new session
in its first message, and the items whose trigger phrases match the user's new messages go before
those messages in the turn. The model also reads items with `memory.recall`, and some tool results
list related items in a `related` field. All come from the [memory store](./store.md), so a pin, an
edit or a forget reaches the conversation on its next turn, or its next session for the index. A
forget also cleans up every session copy that could still hold the item, and the next turn runs on a
session rebuilt from the event log. The turn these parts fit into is in
[conversation turns](../core/conversation-turns.md), and what a new session opens with is in
[session opening](../core/session-opening.md). With `log.read`, the model finds past messages by
their words or their meaning across the whole log ([reading the log](#reading-the-log)).

## The pinned core

The pinned core is the set of active pinned items, such as the user's name. The user pins and unpins
from the memory view and the CLI, and the model asks to pin and unpins on its own
([pins](./writes.md#pins)). A new session renders it in its first message under a heading for each
subject, the user's items first, then the shared items, then self-notes, each item with the line
that says where it came from and how it came up, in pin order within its subject. That message stays
in the session's transcript, so a pin never changes the system prompt or the cached prefix of the
history after it.

A resumed session holds the core as it stood when the session opened, and the model's own earlier
turns, which can repeat a value the user since changed. Each turn reads the core again, and the turn
after it changes puts a change note before the user's message. The note renders each pinned or
changed item as the opening renders it, with the line that says where the item came from, so a label
such as unconfirmed reaches the model with the edit. It names each unpinned item by its short ID,
states the rule that the note wins over the opening's copy and anything said earlier, and ends with
the core's item count and its tokens against the budget. A new session's first turn gets no note,
because it opens with the current core. The turn-ended record lists the core's item and version
references, where the version is the item's revision, so a label edit shows in the note, and the
next turn compares the current core against them, so the note survives a restart and needs no state
outside the log.

The core has a token budget, configurable in the deployment configuration, because it rides in the
cached prefix of every session and a long core costs every turn that reads it. The store refuses a
pin, or an edit or undo of a pinned item, that would take the core past the budget, with the
`PINNED_CORE_FULL` error code, so the user unpins something first. The store counts the core as the
opening renders it, each subject's heading and each item's quote included, because a long quote or a
heading with the user's name takes as much of the prefix as a long text. Only the item's date
differs in that count: every date counts at its widest, with a two-digit day and a year, so the
count never depends on the day an item was saved. The store counts tokens as a fixed share of
characters, which needs no tokenizer and errs toward the larger count for English text.

The model sees how full the core is, so it notices before the core grows into a second memory store.
The session opening's status gives the number of pinned items and the core's tokens against the
budget, through two entries that the memory package owns
([status](../core/session-opening.md#status)), and the change note repeats the figures after the
core changes. The figures inform and block nothing: only the budget refuses a pin.

## The memory index

A new session's first message holds a `memory-index` block right after the pinned core. It lists
every active item that is not pinned and has not lapsed, grouped by subject (the user's items, then
the shared items, then self-notes) and then by topic. Each topic is one row with its item count and
its items, each as its short ID and gist, newest first. A topic belongs to one subject, so `home`
under the user and `home` under the shared items are 2 rows. A topic's row is the part of the item's
topic before its first `/`, ignoring case, spelled as the row's newest item spells it. The part
after the first `/` is a sub-topic.

The block opens with a line that says what the index is, that `memory.recall` with `itemIDs` reads
an item in full, and that `memory.recall` with `topic` opens a folded topic or a sub-topic such as
`people/friends`. The store builds it from the in-memory label entries and one read of the item
projection under the store lock. It also reads each topic's
[folded order](./store.md#the-folded-order) from the `memory.fold_ordered` records, which seal the
topic name. It decrypts no item and writes no record. The session renders the block once, when it
opens. An item that lands later reaches the model through a recall, the per-turn search or the next
session's index.

The block has its own token budget, `index_tokens`, apart from the pinned core's. The store counts
every line of the block with the same estimate it uses for the core. While the count is over the
budget, it folds the sub-topic with the most items, in any topic, to its count and 3 items, and
keeps the sibling sub-topics open. A topic with sub-topics shows the items filed under the topic
itself, then each sub-topic on its own, open or folded. The store folds a whole topic only once
every sub-topic in the block is folded, including each sub-topic with 3 items or fewer, which shows
the same items folded. It then folds the topic with the most items, and the row shows its count, its
3 items and its sub-topics with their counts. A topic with 3 items or fewer shows them all when
folded, so the store never folds it. A topic with no sub-topic, or a sub-topic, with more than
`index_open_topic_items` items starts folded, and so does a topic whose every sub-topic starts
folded.

A folded row shows the 3 newest items unless `memory.set_fold` set the topic's order to oldest,
which shows the 3 oldest, labelled `oldest:` in place of `newest:`
([the folded order](./store.md#the-folded-order)).

When every foldable topic is folded and the count is still over, the store drops topics into a
closing line that gives their number and their items, the topic with the fewest items first. A tie
in any step goes to the later topic or sub-topic in the block's order. `memory.recall` with `topics`
lists every topic, so a dropped topic stays reachable. A budget of 0 turns the block and its status
lines off, and the schema refuses a budget from 1 to 2,999, so the block always fits its opening and
closing lines. The closing line reads "and N more topics with M items: list them with memory.recall
topics".

The status block gets 2 lines from the same read as the block: the count of active items that are
not pinned, and the block's tokens against its budget. The opening record stores those 2 numbers, as
it stores every status value, and no item. A task with `memory: none` gets no memory block, and the
sessions module reads no index for it. nixie writes no record of what the block showed, so
[trigger push](#per-turn-retrieval) can still place an item whose gist the block showed. The block
goes to the model that runs the turn and to no other model. The sessions module places the block,
and the memory module renders and counts it. The sessions module reaches memory only through its
port.

## How an item reads

The pinned core and the retrieved block both speak to the model as its own memory, under a header
that calls the items memories and not instructions, so item text never reads as a command. Each item
shows its text inside a `<memory-text>` element with a random ID of its own, which
[sealed outside text](../core/conversation-turns.md#sealed-outside-text) describes, so a stored
memory cannot close its element and pass as an instruction. The seal covers the text and the quote,
each in an element with its own random ID. The line below the text is nixie's own words. The pinned
core, the pinned-core change note, the retrieved items and the retrieved self-notes all seal each
item. Under the text sits one line that says where it came from in plain words, such as
`b7kq2m9xza v3 · 13 Oct 2025 · you noted it · from a pasted page · Sam approved`. The line gives the
item's short ID and version, the day it was saved, who noted it, what backs it and who confirmed it,
and leaves out a part that does not apply. The day shows in the deployment's default time zone, and
shows its year only when the year is not the current one. An item with a quote the gate checked
shows the quote, in a `<memory-quote>` element, under the line, as how the item came up, so the
model can weigh a summary against the user's own words.

The line takes its words from the version's stored origin, source and approval, and never changes
them, so an approved item keeps outside content as its source and still reads as approved:

- Who noted it: the conversation reads as `you noted it`, because the model reads the line, and a
  task as a task. A version the user saved names no one here, because what backs it names them.
- What backs it: the user's typed words read as the user by name, said this. Outside content always
  says so. A remember proposal held because its quote sat in a quoted block of the user's message,
  such as a forwarded email, reads as from a pasted page. Any other outside content reads as
  unconfirmed, because the store keeps nothing that tells the model's own note from a web page it
  read.
- Who confirmed it: a version from a proposal the user approved reads as approved by the user by
  name. The approval belongs to the version, so a restore or an undo, which the user runs without a
  proposal, reads as unapproved even when it brings back approved text.

The model ID that wrote an item stays out of this line and in `memory.recall`, because it serves
checking an item and not answering with it. A self-note is the exception: its line names the model
that wrote it, as [per-turn retrieval](#per-turn-retrieval) says.

## Item usage

Each item in a `memory.recall` result carries a usage line with how often memory surfaced it, such
as `surfaced 14 times (9 by search, 5 by push), last 3 days ago · recalled by ID 2 weeks ago`, or
`never surfaced`. The model reads it to judge whether an item earns its place. The counts come from
the `memory.recalled` records written before the call, so a recall never counts itself:

- A record with a search mode inside a `memory.recall` call counts as a search, and one outside any
  call counts as a push.
- A recall by ID that returned its result adds only the `recalled by ID` time. A list, a turn note
  and a call that never wrote its result count for nothing.
- The date after the counts shows only for an item saved before the log's first usage record, so the
  reader knows the counts miss part of its life.

`memory.list_unused({ days })` lists the active items that no search or push surfaced in the last
`days` days, with the never-surfaced items first and then the longest unsurfaced. It leaves out
pinned items, because the session's opening holds them and no push places them. Each entry holds the
item's short ID, topic, gist, the day the item was first saved as `created`, its usage line, and
`neverFiredTriggers`: the trigger phrases of an item that no push ever placed, which are the ones to
reword. A page that outgrows the recall page limit ends with a `next` cursor that the model passes
back as `cursor`. The tool writes no `memory.recalled` record, so listing usage never changes it.

## Per-turn retrieval

Before each turn, the conversation asks memory once, through one method of its memory port, what the
turn brings. The input is the readable text of the user's new messages, the thread, the names to
leave out and two lazy lists of what the session already holds. The memory module decides which
pushes run, picks the items and places them. A task run that has no memory asks nothing.

Trigger push is the only push, and no other search places an item without a tool call. It matches
the turn's text against each item's [trigger phrases](./store.md#the-indexes) and places at most
`trigger_items` items, 3 by default, whose best phrase scores at or over the floor. A self-note
counts toward the same cap. An item with no trigger phrase never matches, and `trigger_items` of 0
turns the push off. An item matches when its best phrase clears the keyword floor
`trigger_min_score` or, with an encoder, the similarity floor `trigger_min_similarity`.

The push picks no pinned item, because the session's opening holds it, no item past its end time and
no item whose current text version the session already holds. With an encoder and an index of a few
dozen phrases, a message such as "when is the boiler service due?" places the item whose trigger
phrase is "boiler service appointment", and a message that shares only function words with a phrase
places nothing, as [the store](./store.md#the-indexes) explains. The search leaves out the user's
name and the names the deployment configuration gives the agent, because nearly every item names one
of them. The store drops each query word that the index stems the same as one of those names,
whatever its case, and leaves the names out of the text it encodes. While the vector index rebuilds
after a start, a search places keyword matches alone.

The block ends with a line that tells the model the items are the ones closest to the turn and not
all that memory holds, and to check what was said or decided with `memory.recall` or `log.read`
before stating it.

Placing reads each pick's current text version under the delivery lock, so the version a turn sees
is the version it records. A pick that was pinned, retired or forgotten since the selection drops
out, and no other match takes its place. The turn appends one `memory.recalled` record, which lists
each placed item and version with its scores and how the search ran, and never holds text, a trigger
phrase or the name of a push. A turn that places nothing appends nothing. The turn-ended record
lists the same references. Neither record holds the text, so a later forget leaves no readable copy
of what a turn saw. The block rides in the message the guest sends and never in the user's message
record, so a rebuilt session's recent turns leave retrieved text out.

The defaults of the floors come from a measurement on invented items with the `mdbr-leaf-ir`
encoder, over indexes of 2, 19 and 52 trigger phrases. A message that shared one rare word with a
phrase scored the same as a message that meant the phrase, so no keyword floor separates them. The
default `trigger_min_score` of 6.4 sits above every such near miss, at the cost that a deployment
with a small index rarely matches by keyword: BM25 weighs a word by how few phrases hold it, and in
an index of 1 or 2 phrases every score is about 0.

Until the index grows, only the similarity floor can place an item, and it still misses some
messages that use a phrase's words: on an index of 2 phrases, "is the piano tuned again?" scored a
similarity of 0.55 against the piano item's phrases and placed nothing. A near miss reached a
similarity of 0.56, above the 0.3 floor of a search the model asks for, so `trigger_min_similarity`
defaults to 0.57. Messages that only paraphrase a phrase score from 0.39 to 0.46 and place nothing
at these floors. A floor set for one encoder is wrong for another, because scores depend on the
encoder.

The conversation finds the versions a session holds by replaying the thread's records from the start
of the step that wrote its last opening or invalidation, and only when the memory module asks for
them. A version counts as held when a recall delivered it in a step whose turn ended, before the
turn's last result. A step that errored or stopped ran on a session that its retry starts again from
the last boundary, and a recall after the last result reached a part of the session that the next
turn never resumes.

When the user interrupts a turn, a recall that finishes after the interrupt never gives the model
its result, so the turn counts only the recalls whose tool result came before the interrupt. The
turn's record keeps the newest recall it saw at that result for this reason. A first session, and a
session rebuilt after an invalidation, holds what its step delivered. A turn that finds its session
lost reads its context again without the exclusion, and the new session counts what that turn
retrieved and what its opening recalled, because the step's first recall served the lost session.

An edit makes a new version that the session has not seen, so an edited item matches again. The
exception is an item the session wrote, because the model already has its text: the push picks no
item that a memory write on the thread touched since the session's start, whether the write made a
version, changed a label or pinned the item. The user's own writes from the screens carry no thread,
so they never count. A recall that the model calls itself excludes nothing, and `memory.recall`
still returns an item the session wrote.

When a search or a log read rejects, the turn's step records the error and retries after a delay,
and a task fails after 3 errors in a row.

The retrieved block puts the user's items and the shared items each under a heading of its own, so
the model reads a deal or a nickname as something between it and the user and never as a fact about
the user alone.

Trigger push places [self-notes](./writes.md#self-notes) beside the other items, and a self-note
counts toward the same cap. The notes go in a block of their own after the retrieved items, under a
label that calls them the model's own notes about itself, which the user approved, and not
instructions. Each note shows its text and one line with its short ID, version, date and the model
that wrote it, so the model reads a note as an earlier model's view of itself and not as a fact
about the user. The turn's records list the notes with the items, so a note the session holds takes
no slot on the next turn.

The blocks before the first message keep one order: a new session's opening, the pinned-core change
note, the retrieved items, the retrieved self-notes, then
[the events block](../core/conversation-turns.md#the-events-block). The user's own words come last,
so the model reads each block as context for them.

## Related memory on a call

`reminder.set`, `task.start`, `task.define` and `skill.write` each look memory up after the call
applies. The lookup searches memory with the call's text arguments: the name and the note of a
reminder, the name and the brief of a task, the name and the files of a skill. It uses the same
encoder and the same floors as [per-turn retrieval](#per-turn-retrieval), `trigger_min_score` and
`trigger_min_similarity`, and takes at most 3 active items. A retired, forgotten or lapsed item
never shows. The result gains a `related` field that lists each match as its short ID and its text,
and a call with no match has no `related` field. The text is untrusted content, because an item can
hold outside text.

The call has applied before the lookup runs, and the lookup never holds, refuses or asks. A lookup
that fails, or that runs past its deadline, leaves the result without `related` and logs the failure
with the call's ID. The lookup writes no `memory.recalled` record, so it counts for no item's usage.
A call that a refusal or an error ends looks nothing up. Neither does a `task.start` whose started
task holds no memory, nor a `skill.write` that waits as a proposal for review.

The model reads `related`, but the log record of the tool result never holds it. A forget of an item
erases the item's keys, and a copy of its text in a result would outlive it. A call that runs after
the user approves it returns no `related` at all: the step keeps that call's result in memory until
a later turn reads it, and a forget can land in between.

The lookup ranks a page of matches at a time and drops each retired, lapsed or forgotten item before
it counts toward the 3, so inactive items that rank higher never hide an active match.

The memory module owns the lookup, and the server passes it to each tool as a dependency, so no
module imports another module's internals.

## Reading the log

The conversation's model reads its own thread of the [event log](../core/event-log.md) with the
`log.read` tool, so it can look back past what its session holds and propose memories from older
messages. A read returns one page of entries, each with its event ID, which is the record's
sequence. A read with no search runs oldest first. The model picks the types of entry with
`include`, a list of 1 to 4 names: `owner` for the user's messages, `assistant` for the replies,
`tools` for tool results and action outcomes, and `tasks` for task messages. A read without
`include` reads `owner` and `assistant` only, so a search skips the words of fetched pages and API
responses. A tool result also carries the event ID of the call it answers, as `callEventID`, because
the model sees a call's ID nowhere else. The model narrows a read by a time range or by words that
every entry must hold, and pages on with the cursor the read returns. A page never exceeds the tool
output limit: when its entries would, the read returns the first ones that fit, with a cursor after
the last of them, so a `limit` of 50 over long tool results returns fewer entries.

A search of the user's messages and the replies runs on the [log index](#the-log-index) and covers
the whole log. Every other read runs the scan below: a read without a search, a query of words that
the index drops, and any search while the index is still building after a start. A word search whose
`include` names `tools` or `tasks` beside `owner` or `assistant` answers the owner and assistant
matches from the index first, newest first, and then scans only the tool results and task messages.
The last indexed page returns the cursor `t0`, and `t` with a number continues that scan.

Each scan returns a bounded number of entries. It decrypts 500 records a page, and when a page holds
no entry it reads the next 500, up to 5,000 records in one call, so most searches find their match
in one call. The read skips each record of a type missing from `include` before it decrypts it, so
the 5,000 records count only the included types. A search of the conversation then reaches past any
number of tool results. The read stops at the first page that holds an entry, so a result stays one
page of the usual size, and an empty page costs little. A search that still finds nothing in those
5,000 records returns a cursor and a `note`, with no entries. The note holds the time span of the
records the read covered, and a line that the read stopped early and a match may still exist. The
model passes the cursor as `after` to go on, or narrows the range with `from` and `to`. Only a
`null` cursor means the thread holds nothing more.

### The log index

Two indexes cover the text of the user's messages and the assistant's replies that a read of `owner`
and `assistant` shows. The word index is an FTS5 table in an in-memory SQLite database that the log
writer's connection attaches, so its changes run through the writer's write transactions. It uses
the porter tokenizer. Every word of a message is indexed, function words too, so a search for
`book before dawn` never finds `book after dawn`. The meaning index holds the on-device encoder's
vectors in memory, one per chunk of a message, and ranks by dot product, as the vector index of the
[memory store](./store.md#the-indexes) does. Neither index is stored on a disk, in a table of a
database file, or in a backup. FTS5 keeps the words of a deleted row until its segments merge, so an
index on disk would keep a forgotten message's words after its key went, which
[erasable fields](../core/erasable-fields.md) forbids.

One feed reads every readable message in order, and then each new commit, so the start build and the
live updates are the same code and a rebuild from the log gives the rows of the live index. Before
it adds a message, the feed reads what the log already hides: the targets of each unfinished record
forget and conversation reset, and every reply that a void took back. After a restart, the index
never shows a message whose forget began but whose key is still live, nor a reply between the batch
that holds it and the batch that holds its void. At start the feed builds the word index in the
background, which never delays the server's start, and logs `log_index.built` with the duration and
the message count. The meaning index follows: it encodes the messages in batches and logs its own
`log_index.built`. When the encoder fails on a message, the meaning index counts as failed until the
next start, and `about` says that the search failed, so the index never reports ready beside a
message it could not encode. Until a half is built, `log.read` answers with the scan, and a read
with `about` refuses with a line that says the index is still building. A deployment without an
encoder has the word index only, and `about` says that meaning search is not available. Only a
readable message is indexed: a forgotten or expired one never gets a row.

A `query` read finds every message that holds every word, newest first, with no scan limit. The
words match as stems, so `walk` finds `walking`. A read with `about` takes a description in place of
words and ranks the messages by their best chunk, best first, and the newest first among equal
scores, so a rebuilt index ranks as the live one does. A read takes `query` or `about`, never both,
and both honour `from`, `to`, `include`, `limit` and `after`. An `about` read refuses an `include`
that names `tools` or `tasks`, because the meaning index holds only `owner` and `assistant` entries.
The cursor of a word search is `w` and a sequence, and the cursor of a meaning search is `m`, the
score and the sequence of the last entry, so a page after a forget still starts after that entry. A
cursor of one kind sent to another kind of read is refused. The read decrypts only the records it
returns, and it drops a record that no longer shows. A reply that was voided leaves the index when
the feed reads its void.

Each forget path cleans the index in the same erasure. A record forget and a conversation reset
remove their rows when they hide the target, and each forget that deletes keys, a moment's destroy
included, then removes every row whose key is gone from the key store. That second step also covers
a message that the feed read before a forget began. The index adds a row only after it checks the
key in the same queued step as the insert, so a sweep never runs between the check and the insert. A
forget also marks its records, or the last sequence of its thread, as hidden when it removes the
rows, and the feed never adds a hidden record, because the key of a record in a forget that has
begun still reads until the forget removes it.

A read without `record` clips each entry's text at 2,000 characters and marks the entry `isCut`. A
read with `record`, the event ID of one entry of any type, returns that entry whole, in pages under
the same byte limit as `memory.recall`. The `next` cursor of each page is the offset of the page
after it, and the tool refuses a cursor inside a character. A read with `record` refuses an entry
outside the log thread it reads, with the same answer as for an entry that does not exist. The tool
reads only the log thread of the caller: a task's own thread, or the conversation's thread for the
conversation and for a [task with the log grant](../core/started-tasks.md#start-options). Each entry
keeps its role, so a granted task tells the user's words from a task report. The tool declares only
a read, so the starter rule `allow-reads` allows it.

The log holds outside text, such as fetched pages and pastes, so every entry counts as outside
content to the decision point. A message of the user's reads as a rebuilt session's recent turns
show it, with each pasted or dropped span in its own block and a marker line for each image and each
audio file, and a search matches only the words, never those blocks. A log read never returns an
image's or an audio file's bytes, so memory learns only what the user wrote.

An action that the action runner settled keeps the connector's result on its outcome record, which
no tool result holds, so a read with `tools` in `include` lists that outcome as a tool entry: the
tool, the action ID and the status, then the result or the reason. An approved `computer.run` shows
its exit code, `stdout`, `stderr` and seconds this way. An action that ran inside the turn has a
tool result of its own, so its outcome adds no entry.

A tool entry shows the call's `result` or its `message` alone, so a field the tool records under
`hidden` never reaches the model, and `moment.read` prints a tool result the same way. A stored
result of an earlier release can hold a UUID under `momentID`, `itemID`, `momentIDs` or `itemIDs`,
so the entry prints that UUID's short ID, read from the live row. A UUID under `proposalID` prints
the short ID derived from it, with no row read. The entry leaves the key out when no live row gives
a short ID: the item has no row, or the moment was destroyed. An element of `momentIDs` or `itemIDs`
with no short ID leaves the list. A word search matches the printed text, so it finds the short ID
and never the UUID. A failed row read fails the call and never falls back to the UUID. The call's
record holds only the event IDs it returned, so a forget leaves no readable copy of what the model
read, and a forgotten message reads with no text and never matches a search.

The model opens one image with the `log.read_image` tool, by the event ID of the user's message that
holds it and the image's number in that message, which comes from the message's `<dropped-image>`
marker in `log.read`, or from the `images` of a record that
[`moment.read`](./moments.md#reading-moments-back) returns. The tool returns the image to the model
as image input beside its media type, through the [tool calls](../connectors/tool-calls.md) path
that keeps the bytes out of the result record. It reads only the log thread of the caller, as
`log.read` does, and it refuses with "image unavailable" once the user forgot the message, or when
the record is not one of the user's messages or holds no image of that number. The image counts
against the session's [image caps](../core/conversation-turns.md#inbox-records-as-messages), and the
tool refuses an image that would pass either cap.

A memory write that quotes a message passes that message's event ID with its quote, from the
message's stamp in the session or from a log read entry. The content gate then checks the quote
against that one record in place of the recent window, under the same quote rules: the record must
be a message the user sent on the thread the caller may read (its own, or the conversation's under
the log grant), and the quote must lie in text the user typed. A reply or a tool result never backs
a write, because nobody typed it, so a quote that only a fetched page holds becomes a proposal. The
token check and the checker run as for any other write
([the content gate](./writes.md#the-content-gate)). For an uncited quote from a task with the grant,
the gate searches the task's own thread, so the quote becomes a proposal with `no_quote`.

## Forgetting and the live session

A forgotten item can sit in the conversation's session: in a retrieved block, in the pinned memory
of a session's opening, or in the model's own words. An item forgets through the erasure runner in
`modules/log`, as [the store's forgetting](./store.md#forgetting) describes. The runner runs this
session cleanup as one step of that forget, and the forget finishes only after the cleanup returns.
A [forget of one message or reply](../channels/api.md#forgetting-a-record) runs the same cleanup,
because the session holds the record's text too. The cleanup's records name the item or the record
it ran for. The cleanup runs in order:

1. It aborts every turn in flight and waits for each one to end, so it never removes a transcript
   that a live CLI still writes. The assistant's own `notebook.forget` starts the cleanup only after
   its calling step has ended, so that turn is never aborted
   ([forgetting a note](./notebook.md#forgetting-a-note)).
2. It waits until the step that ran the last turn commits, fails or loses its lease, because a step
   whose turn ended before the forget can still commit a session summary, and the later steps erase
   that summary once it is in the log.
3. It commits a session-invalidated record on the conversation's thread. From then on, no turn
   resumes a session that existed before the record.
4. It deletes the key of every session summary on the conversation's thread, because any summary can
   hold the forgotten text ([compaction](../core/compaction.md#forgetting)).
5. It removes every link the thread's sessions numbered, for a fetched page or a search hit, and
   every page they stored, because a link's target or a page can hold the forgotten text
   ([web fetch](../connectors/web-fetch.md#link-ids)).
6. It starts the guest in the conversation's sandbox with a purge frame, and the guest removes the
   CLI's whole state directory, every transcript and fork included.
7. It commits a session-cleanup-completed record.

The cleanup then runs the same steps on the thread and in the sandbox of each open
[started task](../core/started-tasks.md) that reads memory, one task at a time. A forget of a record
also cleans the open task whose thread holds the record, whatever its memory setting, because that
task's session holds the record's text. A record on the conversation's thread also cleans each open
task with the log grant, because its session can hold the record's text from a log read. A task that
reads no memory never received an item, so a memory item forget or a moment forget leaves its
session as it is. A [note forget](./notebook.md#forgetting-a-note) cleans the conversation and each
open task whose tool list holds a notebook tool, because a note's text reaches a session only
through those tools.

A turn and a cleanup never overlap: a turn that starts while a cleanup runs waits for it, and each
cleanup waits for the one before it. Turns never wait for each other, because a runner that took a
step over after its lease expired must not wait on the turn the stale runner still holds. A crash
mid-cleanup leaves the item forgetting with its `erasure.started` record open, and the erasure
catch-up at the server's start runs the cleanup again before any runner claims work. Every step is
safe to run twice. The aborted turn's step fails and runs again after its retry delay, and that
rerun finds the invalidated record and rebuilds the session.

The user may have read a reply that the aborted turn wrote, so the turn keeps it and writes no void
([conversation turns](../core/conversation-turns.md#records-of-a-turn)). Each reply names the
messages that the turn had read when it wrote the reply. The conversation's rerun acknowledges those
messages as answered, so the user never gets a second answer, and runs no turn when no other message
waits. The rerun answers every other message, including one that landed before the reply but that
the turn had not read. A rerun that starts while the cleanup still waits voids no lost reply until
the cleanup ends, so it sees the invalidated record and leaves the kept reply alone.

A shutdown ends each wait of a cleanup: for a turn to end, even a stalled one, for a step to commit
and for the guest purge to answer. The runners stop before the notebook and the memory store, which
wait for the cleanups in flight, so the server ends those waits as the runners begin to stop. A
cleanup that ends this way fails, and the next start runs it again.

Backups and the memory export leave out the SDK transcript, a cache in the sandbox, so the purge in
step 6 removes every copy of it.

A request already sent to the model provider keeps the text it received. The cleanup removes nixie's
copies and cannot recall that one.
