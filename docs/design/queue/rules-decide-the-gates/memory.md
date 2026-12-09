# Memory and spans

- **Status:** draft
- **Part of:** [rules decide the gates](README.md), pull request 5
- **Decision records:** [0008](../../../decisions/0008-memory-write-review.md)

A memory write your rules allow applies at once, with undo, and names the events it came from. Code
labels the memory from those events. The client keeps marking pasted text for the model, and stops
guessing which text you typed.

## Shape

```mermaid
flowchart LR
  write[memory.remember or memory.edit] --> rules[your rules]
  rules -->|allow| apply[apply at once, with a notice and undo]
  write -->|eventIDs| sources[code reads each event's kind]
  sources --> label[the memory's label]
```

## Contracts

### Memory writes

```ts
// modules/memory
await memory.remember({
  text: 'Geoff flies to Lisbon on 3 March.',
  gist,
  topic,
  eventIDs: ['4182', '4190'], // 1 to 20 events that log.read({ record }) can open, in any thread
});
// → the result the tool returns today
//   or { status: 'error', code: 'UNKNOWN_EVENT', eventIDs: ['99999'] }

await memory.edit({ /* …existing fields */ text, eventIDs: ['4201'] });
// eventIDs is optional: the new version keeps the sources of the version it edits, and eventIDs
// adds the events of a fact the edit brings in, such as the sources of items an audit merges into it.
// quote and eventID leave both tools. A write from a photo keeps image, and its eventIDs name the
// photo's message too.
```

```ts
// modules/memory: a version's sources, set by code from each cited event at write time, and kept
// with the version, so a label survives a forget of its event
interface MemorySource {
  eventID: number;
  kind: 'owner_message' | 'assistant_message' | 'tool_result' | 'task_message'; // from the record's type, which a forget leaves
  tool: string | null; // the tool whose result it is, such as mail.read, a queued action's outcome included; null for a message
  task: string | null; // the task's short ID when the event sits in a task's thread
}
```

The line under each memory in a session, and the memory view, read from its sources, such as
`cites your message #4182`, `cites a mail.read result #4190` or `cites #4182, since forgotten`. The
memory view opens each cited event.

### Message spans

```ts
// libs/contract
sentSpanSchema.source; // 'typed' | 'pasted' | 'dropped'
// The client marks a span pasted or dropped from the browser's input type, and every other span typed.
// 'unknown' from an older client reads as typed.
```

## Constraints

### Memory

- A memory write goes through the decision point like any other call, and the starter rule
  `allow-memory-writes` allows it. The memory gate, the checker, the quote and token checks, memory
  proposals and their duplicate check are gone.
- The rules that a self-note, a subject move or a photo write needs a rule that checks its argument
  are gone.
- An applied write keeps its notice and its undo.
- An ask rule that catches a memory write holds it as an ordinary action proposal.
- A memory proposal still open at the upgrade lapses, and the upgrade's notice lists each one.
- Each cited event must be one that `log.read` can open by ID with its text, so an event already
  forgotten or expired refuses with `UNKNOWN_EVENT`. An event forgotten after the write keeps its
  source, which then shows as forgotten.
- An edit and a restore keep the sources of the versions they copy. An edit's `eventIDs` add to
  those sources.
- Code sets each `MemorySource` from the cited event's record, and a tool argument never sets one.
- A version keeps its sources after a cited event is forgotten.
- A version written before this change keeps its quote and reads as it does today.
- A write whose text or labels hold an invisible format character refuses with an error that names
  the character.
- `memory.retire` takes no quote and no event.
- The `memory.remember` and `memory.edit` descriptions tell the assistant to cite the events a fact
  came from, so the memory can be checked later against where it came from.

### Message spans

- The client keeps marking pasted and dropped spans, and the server keeps wrapping them in
  `<pasted>` and `<dropped>` blocks for the model.
- The client's fallbacks to `unknown`, its multi-word rule and its Gboard rule are gone. Where the
  client can't map an edit to spans, the whole message is one `typed` span.

## Decisions

- **A memory write your rules allow applies at once, with undo, and names its source events.** Code
  labels the memory from those events. [0008](../../../decisions/0008-memory-write-review.md)
- **An edit keeps the sources of the memory it changes,** and a retire needs none.
- **The memory tools' descriptions give the assistant the reason to cite,** and no code refuses a
  write for a weak citation.

## Designer's calls and assumptions

- **Your whole message labels as yours, pasted spans included.** Text you paste is text you chose to
  give nixie. Content nixie fetches labels as a tool result.
- **An invisible format character refuses the write.** Stripping it would change your memory without
  telling you.
- **A memory write follows the decision point with no memory-only rules.** The subject and image
  rules existed to stop a write that the checker couldn't vouch for.

## Accepted risks

- **A planted memory steers a choice inside your limits,** such as which shop nixie buys from. It
  reaches you. The memory view shows the memory and its sources, and you undo it.
- **The assistant cites the wrong event,** so a fact from an email reads as yours. It reaches you.
  The citation opens the event, and you undo the memory.

## Builder decides

- The labels each `MemorySource` kind shows, as long as each names its kind and its event.

## Out of scope

- The notebook's tools, which take no quote.
- A task definition's `memory` option, which decides which memory tools a task holds.

## Open questions

None.
