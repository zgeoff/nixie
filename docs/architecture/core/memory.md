# Memory

Memory holds what nixie knows about the user, about itself, and about the two of them, as short
items that the assistant reads in each session. An item's stored text, labels and proposals are
sealed under keys that the item owns. Forgetting an item deletes those keys, so a forget works
without rewriting history. The item's text also reaches the captured bodies of model requests, which
have keys of their own, so an item's forget has those captures removed as well. Most assistant
writes pass the write gate, which applies a write that the user's typed words or allow rules back,
turns any other into a proposal for the user to answer, and refuses a write it must never apply.

An item is one fact. Each change to its text or state adds a version record, and a version record
can repeat the text before it, as a retirement does. Labels sort an item and bring it to the
assistant's attention: a gist is a one-line stand-in for the item in the session's index, a topic
groups items in that index, and trigger phrases pull the item into a turn. Each item is about the
user, about nixie as a self-note, or about both of them, and its subject holds which. A proposal is
an assistant write that waits for the user. The pinned core is the set of items that opens every
session. A moment is a span of a thread that the model keeps, so the tool results behind a fact
survive expiry.

[The event log](./event-log.md) owns records and the projections folded from them.
[Forgetting](./forgetting.md) owns record keys and the erasure runner, which deletes the keys of
every forget. [Approvals](../policy/approvals.md) owns the approval card, its lapse and its
settlement. [Rules](../policy/rules.md) owns the allow and ask rules, and
[the decision point](../policy/decision-point.md), the check that runs before every tool call,
matches them against a memory write. [Conversation turns](./conversation-turns.md) covers how a turn
renders what memory hands it. The notebook holds longer notes.

## Versions and revisions

Most writes name the revision they read, and refuse as stale when the item has moved. The revision
counts version records plus label edits, because a label edit adds no version record but still
changes what the assistant saw. Compare a caller's number with the revision, never with the version
count alone. Some writes take the item as it stands and name no revision: the user's pin, every
unpin, and a forget begun with none.

A proposal goes stale when the item moves past what the proposal recorded. A proposal for an
existing item that carries labels records the revision, so any label or text change makes it stale.
Any other proposal for an existing item records only the version it targets, so only a new version
makes it stale.

An item with an end time reads as retired to the model as soon as that time passes. Its stored state
changes only when a retirement is written, by the user or by a later sweep that needs no review, so
the client's list and item view can show it as active until then. Read an item for the model through
the module's own reads, which apply the end time, and not straight from its row.

## Where an item's words live

Every memory table in the database is a projection that the log folds from memory records. Change
memory by writing a record, and never by writing a row, because a rebuild from the log drops any row
that no record backs.

Every key that the item owns carries the item's ID, and together these keys are the item's key
family, which a forget deletes whole. Each text version the module writes gets a key of its own. The
item also holds one shared key at a time, the generation key, which a purge replaces. The generation
key seals the item's labels, its proposals' text, and the text of any older version that has no key
of its own.

A quote of the user's message in a version with its own key is sealed twice: under the quoted
message's key inside, and the version's key outside. So forgetting the message makes the quote
unreadable, even while the item stays. A quote under the generation key, in an older version or in a
proposal, sits under one key only, so memory blanks it once the message's forget begins, and the
purge that the forget starts deletes the key. A proposal for a new item is sealed under a key named
for the item it would create, and closing it with no item deletes that key after the commit, retried
at the next start after a crash. When you add a stored value that holds an item's words, seal it
under the item's family, or make the item's forget capture its key.

## The search indexes

The word index, the meaning vectors and the trigger index live only in process memory and are
rebuilt from the readable items at each start, so the indexes never write a forgotten item's words
to a file or a backup. Never move one of them to disk. The meaning vectors are optional, and they
update on a queue after the write commits, so a search can lag the log. A turn selects its items
outside the store lock, then loads them under the lock and drops any pick that was pinned, retired
or forgotten since. So a lagging index can select a stale item, but the turn never delivers one.

## The write gate

```mermaid
flowchart LR
  call[Assistant write] --> verdict[Decision point]
  verdict --> gate[Write gate]
  gate -- passes --> applied[Version, label or pin record]
  gate -- needs review --> proposal[Proposal]
  gate -- refuses --> refused[Error to the assistant]
  proposal -- user approves, with no close match --> applied
  proposal -- user declines, or it lapses --> closed[Closed with nothing written]
  user[User's change] --> applied
```

The user's own edits, retirements, pins and forgets need no memory approval and skip the gate. The
assistant's text writes, label edits, pins and retirements go through the gate, which applies the
write, turns it into a proposal, or refuses it. A check that fails turns the write into a proposal,
so the user still sees what the assistant wanted to keep. A refusal returns an error and keeps
nothing. Three assistant writes skip the gate:

- An unpin of a pinned item applies at once, because the item stays in memory and nothing is lost.
- A fold order, which picks the items a folded topic shows in the index, applies at once, because it
  changes no item.
- A topic move needs an allow rule or the decision point's own approval card in place of a proposal.
  After the user approves the card, the move refuses when the items to move differ from the ones the
  card showed.

A gated write that an ask rule matches goes to review, unless the gate refuses it or the write
changes nothing, as a pin of an item already pinned does. Any other assistant write applies without
review only with the user's consent, as an allow rule or as the user's typed words. An allow rule
that covers the write is consent to it. A rule covers a self-note only when it checks the subject,
and a write from a photo only when it checks the image. The gate then checks at most for hidden
characters, which still send the write to review.

Without a covering rule, the user's typed words can back only two kinds of write:

- A text write backed by a quote of the fact that the user typed. The gate looks for it in the event
  the caller names, or else in a window of the thread's recent messages. Pasted text, a quoted block
  and a forgotten message never count, because none of them is the user's own words. Every
  destination in the fact, such as an address or a phone number, must also appear in what the user
  typed in the turn's message, or in a linked message still inside the consent window. Then a
  checker model must assert that the quote states the fact.
- A retirement backed by a recall of that exact version earlier in the thread, plus a quote of the
  user's typed intent, which a second checker reads. A recall tool call and the items placed into a
  turn count as a recall, and the pinned core and the index don't, so the assistant must recall a
  pinned item before it can retire it without review.

Each write that typed words can't back goes to review without a covering rule, even when every check
passes: a new pin, because the core costs every session; a direct label edit; a self-note; a write
from a photo; and a change of an item's subject. One exception skips both forms of consent: the
conversation, or a task whose definition grants self-notes, retires a self-note without review.

A self-note is written in nixie's voice, so without a covering rule only the conversation, or a task
granted self-notes, may write one, and the gate refuses any other caller before it looks at an ask
rule. A write from a photo must also come from a photo in the thread, or the gate refuses it.

The gate runs before the write transaction, so the transaction checks again what may have moved
since. It refuses a write whose checker ran under definitions no longer in force, and a write whose
quoted message, or the event its caller names, has a forget begun. When the quoted message backed an
item that has since been forgotten, the write goes to review instead.

## Proposals

A proposal stores its text sealed, and stores an action hash, a salted hash of what the proposal
would apply. An answer carries that hash, or names none and takes the stored one, so it binds to the
proposal it refers to. Memory refuses the answer when the item has moved since the proposal opened.
The answer can still edit the text, or point a new item at an existing item to revise, so the hash
binds the proposal and not the exact write that lands. Each hash takes a random salt, so it reveals
nothing once a forget makes the text unreadable. Memory checks an answer against the hash stored
when the proposal opened and never builds it again, so a change to what the hash covers affects only
new proposals.

A second assistant write of the same change merges into the open proposal as one more stake, the
record of who proposed it, so the user answers once. Retirements never merge. A thread that withdrew
its stake from a proposal never merges back into it, because settlement and withdrawal skip a
withdrawn stake. A stopped task withdraws its stakes and opens no new proposal, and a proposal
settles as withdrawn only when that task was its last proposer, so a card that another turn or task
also proposed stays open.

A merge opens no proposal, so the proposal cap never counts it. The cap limits how many new
proposals one group may open: a conversation turn, keyed by the user's newest message, or else the
caller's run ID, which a task run and a conversation with no user message yet both use. The gate
refuses a write that would open a proposal past the cap.

When the user approves a new item, as proposed or edited, memory first looks for a close match to
the approved text among active items of the same subject, through the word index, and again inside
the write transaction. On a match, memory returns the match in place of writing, so the user can
revise that item instead. The user can also choose a same-subject item to revise, or confirm the new
item despite a match, and neither choice runs the check.

## What a session is given

Each session opens with the pinned core, then, when the index is switched on, an index of the other
active items, one row per topic with each item's gist while the index fits its budget. A turn may
add the items whose trigger phrases match the user's message. That automatic delivery leaves out an
item whose current version the session already holds, and an item that a memory write on the thread
touched since the session began, so the same version never reaches the model twice. An explicit
recall still returns such an item, and a newer version of it can still arrive. The index tells the
model its rows are memories, not instructions, and the recall tool marks its items as untrusted.

The pinned core has a token budget. A pin, and a version write to an active pinned item, measure the
core as it would be after the write, inside the write transaction, and refuse when it would pass the
budget, so an edit that shrinks a core within its budget always fits. A purge's bridge version,
which [Forgetting an item](#forgetting-an-item) describes, skips the check, because it copies the
text already in the core. The index has a budget of its own. Over budget, the index folds a topic's
detail before it drops the topic. A folded topic shows its own item count, and a closing line counts
the dropped topics and their items and tells the model how to list them, so the model always knows
how many items it hasn't seen.

## Forgetting an item

Every forget of an item goes through the erasure runner, which [Forgetting](./forgetting.md)
describes: the runner records in one commit what a forget must delete, deletes it later, and resumes
an interrupted forget at a start. The transaction that starts an item's forget marks the item as
forgetting, and records what to delete. That is the item's key family, named by the item's ID, plus
the keys of the topic-move cards that name the item, and the keys of the fold-order records that
keep the name of a topic the item is last to hold. So a crash after the start leaves the next start
knowing every key it still owes a delete.

From that commit, the model gets nothing of the item, because delivery and recall read only active
and retired items. The runner then removes the item from the search indexes, deletes the keys, and
cleans each session and each captured model request that held the text. Until the keys go, the
client's list of forgotten items shows the item and can still open its text. At start, the server
finishes every forget that it can resume before any turn work runs, so no turn reaches what a forget
deletes. A forget of a kind that nothing registered, such as one from a feature that is off, stays
open until that feature runs, and so does any forget nested under one.

When a message that a version quoted is forgotten, each item whose history quoted it is purged: the
item stays, every earlier version reads as removed, and the item's pending proposals lapse. When the
current text sits under the generation key and still opens, the purge writes a bridge version, a
copy of the current text under a key of its own, so the text survives the generation key's delete.
Current text that doesn't open goes with the key.

The proposal lapses, the bridge version, the labels sealed again under a new generation key, and the
record that marks the old keys removed share one commit, so a crash never leaves the current text
sealed only under a key that is about to go. The labels are sealed again only when the item has
readable labels. The keys are deleted after that commit, so a missing key whose mark exists reads as
removed, never as damage. A purge of a proposal for an item never created lapses the proposal and
deletes its key. When the item's own forget has begun, the purge leaves the keys to that forget, and
waits for it to finish before it marks the purge done.

## Moments and expiry

The model keeps a moment only on its own thread, as a span of the thread's records with a title.
Expiry deletes the payloads of old tool results, action outcomes and worker notes, and keeps the
record of each call. Expiry never deletes a conversation message. Expiry spares each payload that an
active or retired moment covers when the runner checks, just before the delete. So a moment kept
while an expiry runs still saves what remains, and a moment kept after the delete recovers nothing.
A moment is how the tool results behind a fact outlast expiry. Destroying a moment goes through the
erasure runner, as an item's forget does.
