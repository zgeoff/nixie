# Services that are built

- **Decision records:** [0073](../../decisions/0073-search-sits-beside-events.md),
  [0074](../../decisions/0074-short-ids-are-global.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)

Five parts of the core are built and keep their design: storage, settings, versions, search and
sandboxes. This page gives the contract that features and the other designs build on, and the 2
small changes that remain, both to sandboxes. [Files](./files.md) and [timers](./timers-and-zone.md)
have designs of their own.

## Shape

```mermaid
flowchart TD
  feature -->|its own tables| versions
  feature -->|its own tables| settings
  feature -->|"search.use"| search
  feature -->|"sandboxes.disposable or persistent"| sandboxes
  versions --> log[event log]
  settings --> log
  log -->|each committed event| search
  log --> storage[storage, one writer]
  sandboxes --> runtime[a runtime adapter]
```

Versions and settings are helpers that run inside a feature's own transactions. Search and sandboxes
are services that the distribution starts.

## Behaviours

| What v1 does                                                                        | v2             | v1 test to carry across, or the reason for a change                                                    |
| ----------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| Refuses a second process on the same data                                           | kept, built    | v2 tests the same behaviour, through a symlink too                                                     |
| Refuses an edit made from an older version                                          | kept, built    | `it refuses a skill whose version in force moved since the call read it`                               |
| Keeps every version of a note, a skill and a prompt whole, and reads any of them    | kept, built    | `it stores each version whole, so an older version stays readable`                                     |
| Searches by words and by meaning, and falls back to words while vectors are missing | kept, built    | `it records keyword-fallback when the trigger vectors are unavailable, whatever the other pushes find` |
| Scores an item by the best of its phrases                                           | kept, built    | `it keeps the best phrase of an item so its other phrases never fill the limit`                        |
| Leaves the assistant's and your name out of a query                                 | kept, built    | `it ignores a name word the caller excludes`                                                           |
| Rebuilds every vector at each start                                                 | changed, built | Vectors are stored sealed beside their event, so a restart loads them and a forget takes them          |
| Destroys at start what an earlier process left                                      | kept, built    | `it destroys the code sandbox of a call that a restart cut short`                                      |
| Replaces a kept sandbox whose image has changed                                     | kept, built    | `it destroys a kept owner’s sandbox on an image the release does not hold`                             |
| Gives up a sandbox it can't destroy until the next start                            | changed, built | It tries again after 60 seconds, and the sandbox keeps its slot until then                             |
| Needs the sandbox host to start                                                     | changed, built | nixie starts, and each use fails with the reason until the host answers                                |

## Contracts

### Storage

Features never open the store. They write through the kernel's transactions, on tables named after
them.

```ts
// The storage module. The distribution and the kernel hold it.
await store.withWriteTransaction(async (tx) => {
  /* … */
});
await store.withReadTransaction(async (tx) => {
  /* … */
});
await store.runMigrations(owners, clock.now()); // one transaction, or nothing
await store.writeCopy(request); // both files, at one moment, while nixie works
await store.scrub(); // leaves no deleted value in the file or its log
```

### Settings

```ts
// The settings module, called inside a feature.
const taskSettings = settingsFor<TasksTables>()({
  owner: 'tasks',
  type: 'settings',
  schema,
  defaults,
});

await taskSettings.read(tx);
// → { values: { maxActive: 8 }, version: 3, issues: [] }
await taskSettings.change(tx, { maxActive: 12 }, { base: 3 });
// → { kind: 'applied', values, version: 4, changed: ['maxActive'] }
// or unchanged, { kind: 'stale', current: 5 }, { kind: 'invalid', issues }
await taskSettings.audit(tx); // → [{ version: 4, atMs, actorID, keys: ['maxActive'] }]
```

### Versions

```ts
// The versions module, called inside a feature.
const notes = versioned<NotebookTables>()({
  owner: 'notebook',
  type: 'note',
  body: noteBody,
  undo: false,
});

await notes.edit(tx, note, { base: 4, body });
// → { kind: 'applied', item: { version: 5, state: 'active', … }, changeID }
// or unchanged, { kind: 'stale', current: 6 }, missing, damaged, refused
await notes.read(tx, note, 2); // → found, missing, forgotten or damaged
```

The rest of its calls are `write`, `retire`, `restore`, `flag`, `readMany`, `list`, `history` and
`changes`, with `undo` when the feature asks for it. A feature's `check` can refuse any change with
a code and a message.

### Search

```ts
// The search module. A feature names its own event kinds, and which words of each to find.
uses: { search: search.use({ declarations: [{ kind: 'notebook.note-edited', keywords, vectors }] }) },

const query = await kit.uses.search.encodeQuery('raised beds'); // outside a transaction
const result = kit.uses.search.readHits({ text: 'raised beds', query, limit: 10, minSimilarity: 0.3, isVisible });
// → { hits: [{ subject, score: 7.1, similarity: 0.62 }], mode: 'hybrid' }
// or mode 'keyword', with fallback 'rebuilding' or 'encoder-failed'
```

### Sandboxes

```ts
// The sandboxes module.
uses: {
  runs: sandboxes.disposable({ name: 'run', image, limits, slots: 2, whenFull: 'refuse' }),
  desktop: sandboxes.persistent({ name: 'desktop', image, limits, network: 'public', carryOver }),
}

await using box = await kit.uses.runs.open({ signal }); // null when full, since the kind refuses
await kit.uses.desktop.remove(tx.wired, 'main'); // gone once this commits
```

[Outside access](./outside-access.md#sandboxes-that-go-outside) changes two of these calls: `open`
on a public kind also takes the attempt or the step it serves, and `answer` gets a checked network.

The service tells health how the host is, without a call to it:

```ts
sandboxes.readHost();
// → { isReady: false, lastAnswerAtMs: 1_790_000_000_000, reason: 'connection refused' }

interface SandboxHost {
  isReady: boolean; // false from a call the host didn't answer until one it does
  lastAnswerAtMs: number | null; // null until the host first answers
  reason: string | null; // the runtime's own message, null while ready
}

interface SandboxesService {
  // …existing members
  readHost: () => SandboxHost; // in place of readIsHostReady
}
```

## Constraints

### Storage

- One process holds the store. A second one gets `locked`, by any path to the same file.
- A transaction that waits on anything but the database rolls back with `OutsideWaitError`.
- A released migration never changes. A store that ran an edited, unknown or missing one doesn't
  open.
- Migrations of all features run in one transaction, or none do.
- `scrub` fails while a reader holds the write-ahead log, and its caller tries again.

### Settings and versions

- Values and bodies stay sealed in the event that set them. The tables hold event IDs, versions,
  times and actors.
- A setting whose value no longer fits the schema reads as its default, and `issues` names it.
- When the event that set a key is erased, the key reads as its default.
- An edit names the version it was made from. Of two edits from one version, one applies.
- A forgotten item leaves every list, and reads as forgotten.
- A schema that changes must accept every shape it ever stored, as
  [events and forgetting](./events-and-forgetting.md) says.

### Search

- An owner finds only subjects of its own event kinds. A hit holds no text.
- An event is searchable once its transaction commits, and never when it rolls back.
- A forget takes the words and the vectors in the same commit.
- Loading the encoder never delays a start or a search. A failed load is tried again after 5
  seconds, doubling to 300.
- `isVisible` applies before the limit, so a hidden subject takes nobody's place.
- A search failure names the error and never quotes text.

### Sandboxes

- The service notes a sandbox before the runtime makes it, so a crash leaves nothing unknown.
- One key has one sandbox, shared by whoever has it open. It sleeps when the last one closes it.
- A carry-over that fails leaves the old sandbox in use, and is tried at the next open.
- A kind with no `carryOver` loses its sandbox after 24 hours unused.
- Each call to the runtime ends within 120 seconds.
- A kind that needs a network the runtime can't enforce stops the start, or keeps the kind closed
  when the host answers late.
- `readHost` turns false on a refused connection or a call that timed out. A create that the host
  refused for its own reason leaves it true.
- While `readHost` is false, the host worker asks again after 1 second, doubling to 30.
- When what a sandbox holds must go with a forget, its feature calls `remove` in the write that
  handles the forget.

### What arrives in the middle

| Arrives                  | Storage                                             | Settings and versions                                                  | Search                                                                    | Sandboxes                                                                   |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| a forget                 | The write commits, then `scrub` runs and is retried | An erased setting reads as its default, an erased version as forgotten | drops the subject at the commit. A vector still being made is thrown away | go on, unless the feature removes them                                      |
| a pause                  | goes on                                             | goes on                                                                | encoding goes on                                                          | open ones go on. The clean-up waits, and asking for the host goes on        |
| a crash or restart       | The cut transaction is gone whole                   | nothing in memory to lose                                              | indexes refill from the log, and stored vectors load                      | disposable ones are destroyed, persistent ones go to sleep with their files |
| a silent host or encoder | none                                                | none                                                                   | answers by words, and says so                                             | the open fails at 120 seconds. `readHost` turns false                       |
| the same request twice   | the kernel gives the first result                   | the second is `stale`, or `unchanged`                                  | the same answer                                                           | one persistent sandbox, or two disposable ones                              |
| an older store           | runs the missing migrations, in one transaction     | old shapes still parse, or read as the default                         | vectors of another encoder are made again                                 | an old image is carried over at the next open                               |

## Contracts shared with other pieces

| Contract                                                  | Owner                                               | Who uses it                                                                                             |
| --------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `open` with an attempt or a step, `answer` with a network | [outside access](./outside-access.md)               | sandboxes builds it                                                                                     |
| `readHost`                                                | sandboxes                                           | [backup and health](./backup-and-health.md), and the distribution when it words the code tool's refusal |
| `writeCopy` and the copy marks                            | storage                                             | [backup and health](./backup-and-health.md)                                                             |
| Stored shapes and the saved store                         | [events and forgetting](./events-and-forgetting.md) | settings and versions                                                                                   |

## What each need got

| Need                                                     | Answer                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| The sandbox host's last answer, without calling it       | Provided, as `readHost`                                                                    |
| A persistent sandbox whose only way out is `answer`      | Built. The kind leaves out `network`                                                       |
| A quick wake for a replayed script                       | Built, as fast as the runtime wakes. The [scripts](./scripts.md) design sets its own limit |
| A parser's or a drawer's image that any feature can name | Built. An image is a name in the runtime, and no feature owns it                           |
| A copy of the store from a worker                        | Built as `writeCopy`. The distribution passes it as a port                                 |
| A check that the store still answers                     | Built. Any read transaction does it, and health sets the wait                              |
| An older version of an item                              | Built, as `read` with a version                                                            |
| Words from more than one field in search                 | Built. `keywords` returns a list                                                           |

## Decisions

- **Search is one service, and each feature owns what it derives.**
  [0073](../../decisions/0073-search-sits-beside-events.md)
- **Settings and secrets are two stores.**
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)

## Designer's calls and assumptions

- **`readHost` replaces `readIsHostReady`.** The old call stays true once the host has answered, so
  a host that stops later would look healthy. The builder writes that case as the first test.
- **An unreachable host is told from a refusal by the adapter.** The runtime that serves a
  deployment already sorts its errors this way when nixie starts. The builder moves that into an
  error the service can recognise.

## Accepted risks

- **A search just after a start misses matches by meaning.** The result says `rebuilding`, and the
  next search is whole once the vectors load.
- **A host that fails between two uses shows as ready until the next use.** Whoever opens a sandbox
  then sees the failure, and the host worker starts asking.

## Builder decides

- How the runtime reports an unreachable host to the service.
- The wording of the reason.

## Out of scope

- New runtimes, encoders and engines.
- A settings page, which each feature's web module owns.
