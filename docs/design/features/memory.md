# Memory

Memory holds the facts the assistant knows about you, about the two of you and about itself. Each
fact is one item with a gist, a topic and the records it came from, so you can check it. Pinned
items open every conversation. Others come up when a message mentions them.

## Behaviours

| v1                                                                                                       | v2      | Why                                                                               |
| -------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------- |
| Remember a fact with a subject, a gist, a topic, trigger phrases and an end date                         | kept    | The gist, the topic and at least one source are required                          |
| Cite 1 to 20 events that the fact came from                                                              | changed | `from` cites any record nixie keeps, such as a note or a photo                    |
| An edit keeps its sources and adds new ones. A merge brings the sources of each merged item              | kept    |                                                                                   |
| Recall by words or meaning, by ID, by topic, or page through everything                                  | kept    |                                                                                   |
| An index of topics and gists as a conversation opens, folded to fit 3,000 tokens                         | kept    |                                                                                   |
| Pinned items open the conversation in full, inside a token budget. Changes to them reach the next turn   | kept    |                                                                                   |
| Trigger phrases bring up an item in a turn, except one that the thread already holds or has just written | kept    |                                                                                   |
| Move a topic with its sub-topics, or up to 200 items                                                     | kept    |                                                                                   |
| Usage of each item, and a list of items that nothing surfaced lately                                     | kept    |                                                                                   |
| Up to 3 related memories after a reminder is set, a task or a coding job starts, or a skill is written   | changed | They arrive as context after the step and never inside the other feature's result |
| News in the next turn of items that changed outside the conversation                                     | kept    |                                                                                   |
| You pin, retire, restore and forget on a page, with lists by state and a history                         | kept    |                                                                                   |
| Forget up to 100 retired items together                                                                  | changed | The page forgets them one at a time, so a stop half way leaves the rest retired   |
| Export every item with its versions and sources                                                          | kept    |                                                                                   |
| A notice of each change under the turn, with undo                                                        | kept    |                                                                                   |
| Provenance reads `owner` only when every source is your own message                                      | changed | v2 records who wrote the version, and each source shows its own kind              |
| Two spellings of a topic that differ in case are one topic, in its first spelling                        | changed | v2 stores each topic in lower case                                                |
| Restoring a retired item was yours alone                                                                 | changed | The assistant may restore one too                                                 |
| Choosing what a folded topic shows, the Keep button, and the setting for the index's order               | dropped | You chose to leave out all three                                                  |

## Operations

```ts
// memory.remember
{
  subject: 'owner',
  text: 'The library opens at ten on Sundays.',
  gist: 'library Sunday hours',
  topic: 'places/library',
  triggers: ['library'],
  from: ['msg_ad3a'],
}
// => { kind: 'written', itemID, shortID: 'mem_7k2p', version: 1 }

// memory.edit adds mergedItemIDs; the merged items retire in the same transaction.
// memory.move-topic takes { from: 'places', to: 'errands' } or { items, to }.
// memory.recall adds { topic }, { topics: true } and { after }.
// memory.list-unused takes { days }.
// memory.export and memory.list-citing are yours alone.
```

- A move that waits on a card moves only the items that the card showed.
- A merge keeps every source, also past 20. The limit of 20 is on what one call may cite.
- `memory.export` stages one file in `prepare` and saves it with each item in `copies`, so
  forgetting an item erases the export too. A forgotten item is an ID and a time.

## Usage

`memory.context` and `memory.recall` append `memory.surfaced`, whose clear fields hold item IDs and
the reason: a trigger, a search, the index or a related lookup. A projection counts them. The event
holds no words, so nothing needs erasing from it when a source is forgotten.

## What a turn reads

One context source gives all of it, in this order: the pinned items, the index, news, and the items
that the text brought up. The index comes only when `opening` is set. Marks say what the thread
already holds:

```ts
marks: ['memory:7k2p@4', 'memory-index:all@0', 'memory-news:k9@0'];
```

- News is what changed after the newest news mark, read from memory's own events. An item made and
  lapsed between two turns gives one line.
- An item that this thread wrote is marked as given by the write itself, so the next turn doesn't
  repeat it.

## Related memories

Memory looks for related items after a step that changed something. It learns what changed from the
loop, so no other feature knows that memory exists:

```ts
// ContextQuery, asked again after each step whose actions changed data
readonly changed: readonly { operation: string; text: string }[]; // NEW

// The distribution says which changes are worth a lookup.
makeMemoryContext({ relatedAfter: ['reminders.set', 'tasks.create', 'skills.write'] });
```

- `text` joins the input fields that the operation declares as `content`. A private action gives no
  text.
- The lookup ends after 3 seconds and gives at most 3 active items that the thread doesn't hold.
  When it fails or runs out of time, the source returns nothing, and the model reads nothing about
  it.
- A block names its items in `sources`, so a forget takes it out of the transcript.
- An action that waits for an answer gives its related items when its late result arrives.

## Sources that are notes and photos

- A cited photo is a `files.file` subject. Recall returns it as a file field, and the model sees the
  picture.
- Recall shows up to 25 linked notes on an item, through a read port that the distribution wires to
  the notebook. Only a caller that may read notes sees them.

```ts
memory({
  readLinksTo: (tx, asker, items) =>
    asker.holds('notebook.read') ? notes.readLinksTo(tx.wired, items) : [],
}); // NEW
```

## Tasks

The distribution says which threads get memory. A thread limited to notes about the assistant itself
is refused any write whose subject isn't `self`, before and after the change, also when you approve
it on a card.

## Needs from the core

- **Agent:** a context source asked again after a step that changed data, with the text of the
  change.
- **Agent:** pictures in a tool result, for a photo that a memory cites.
- **Kernel:** whether the asking action's capability holds an operation.
- **Web client:** the hook for lines before a forget, for the memories that cite a message.

## Open choices

- **What provenance means.** v1 looked at the sources, and v2 as built looks at who wrote the
  version. The sketch keeps v2's meaning, because the page lists every source beside the fact.
