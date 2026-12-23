# Services that are built

- **Decision records:** [0073](../../decisions/0073-search-sits-beside-events.md),
  [0074](../../decisions/0074-short-ids-are-global.md),
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)

Five parts of the core are built and keep their design: storage, settings, versions, search and
sandboxes. This page gives the contract that features and the other designs build on, and the
changes that remain, all to sandboxes. [Files](./files.md) and [timers](./timers-and-zone.md) have
designs of their own.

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

| What v1 does                                                                          | v2                              | v1 test to carry across, or the reason for a change                                                                                                                                                   |
| ------------------------------------------------------------------------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refuses a second process on the same data                                             | kept, built                     | v2 tests the same behaviour, through a symlink too                                                                                                                                                    |
| Refuses an edit made from an older version                                            | kept, built                     | `it refuses a skill whose version in force moved since the call read it`                                                                                                                              |
| Keeps every version of a note and a skill whole, and reads any of them                | kept, built. Prompts gain it    | `it stores each version whole, so an older version stays readable`                                                                                                                                    |
| Searches by words and by meaning, and falls back to words while vectors are missing   | kept, built                     | `it records keyword-fallback when the trigger vectors are unavailable, whatever the other pushes find`                                                                                                |
| Scores an item by the best of its phrases                                             | kept, built                     | `it keeps the best phrase of an item so its other phrases never fill the limit`                                                                                                                       |
| Leaves the assistant's and your name out of a query                                   | kept, built                     | `it ignores a name word the caller excludes`                                                                                                                                                          |
| Rebuilds every vector at each start                                                   | changed, built                  | Vectors are stored sealed beside their event, so a restart loads them and a forget takes them                                                                                                         |
| Destroys at start what an earlier process left                                        | kept, built                     | `it destroys the code sandbox of a call that a restart cut short`                                                                                                                                     |
| Replaces a kept sandbox whose image has changed                                       | kept, built                     | `it destroys a kept owner’s sandbox on an image the release does not hold`                                                                                                                            |
| Moves the files to a new image before anyone opens the sandbox                        | changed, not built              | The tests of a background move in `ready-sandbox.heavy.test.ts`, except those where a watch or a call starts or retries a move, and `copy-computer-folder.heavy.test.ts`. An open never starts a copy |
| Tries every 60 seconds to destroy a code run's sandbox, and holds its slot until then | kept, built, for every kind     | `it retries a failed destroy every 60 s, and holds the slot until it succeeds`                                                                                                                        |
| Starts while the sandbox host is down, and works once it answers                      | kept, built                     | `it builds a release bundle that answers live, and degraded while impd does not answer`                                                                                                               |
| Logs when the kernel killed a program in a sandbox for its memory                     | kept, not built, for every kind | `it logs one memory kill line for a turn that ends after the count rose, and none when the count is the same`                                                                                         |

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
  desktop: sandboxes.persistent({
    name: 'desktop', image, limits, network: 'public', carryOver,
    idleMs: 30 * MINUTE_MS, // stays awake this long after the last one closes it
  }),
}

await using box = await kit.uses.runs.open({ attempt: context }); // null when full, since the kind refuses
await kit.uses.desktop.open('main', { action, whenMoving: 'refuse' }); // null while its files move
await kit.uses.desktop.remove(tx.wired, 'main'); // gone once this commits
```

[Sandbox network](./sandbox-network.md) owns what remains of `open` and `answer`: the attempt, step
or action that a sandbox opens for, `opened`, `tunnels` and `GuestProxies`.

The service knows how its host is, and nobody waits to learn it:

```ts
sandboxes.readHost();
// → { isReady: false, lastAnswerAtMs: 1_790_000_000_000, reason: 'connection refused' }

interface SandboxHost {
  isReady: boolean;
  lastAnswerAtMs: number | null; // null until the host first answers
  reason: string | null; // the runtime's own message, null while ready
}

interface SandboxesService {
  // …existing members
  readHost: () => SandboxHost; // in place of readIsHostReady
  healthCheck: HealthCheck; // the part sandboxes, of weight dependency. A service's check is the kernel's
}
```

```ts
// The sandbox lib. Each runtime adapter provides both.
interface SandboxRuntime {
  // …existing members
  ping: (signal: AbortSignal) => Promise<void>; // settles when the host answers. Touches no sandbox
  takeImage: (image: string, signal: AbortSignal) => Promise<void>; // settles once the host holds it
}

class HostSilentError extends Error {} // thrown by any call that can't reach the host
```

## Constraints

### Storage

- One process holds the store. A second one gets `locked`, by any path to the same file.
- A transaction that waits on anything but the database rolls back with `OutsideWaitError`.
- A released migration never changes. A store that ran an edited, unknown or missing one doesn't
  open.
- Migrations of all features run in one transaction, or none do.
- Reads and writes share one connection. Add no second one for reads, unless a measurement shows
  that reads wait behind writes for long enough to notice.
- `scrub` fails while a reader holds the write-ahead log, and its caller tries again.

### Settings and versions

- Values and bodies stay sealed in the event that set them. The tables hold event IDs, versions,
  times and actors.
- A setting whose value no longer fits the schema reads as its default, and `issues` names it.
- When the event that set a key is erased, the key reads as its default.
- An edit names the version it was made from. Of two edits from one version, one applies.
- A forgotten item leaves every list, and reads as forgotten.
- A schema that changes must accept every shape it ever stored, as
  [stored shapes](./stored-shapes.md) says.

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
- One key has one sandbox, shared by whoever has it open. It sleeps `idleMs` after the last one
  closes it, and at once when the kind names none. Opening it again in that time finds it as it was.
- The service calls `takeImage` for each kind's image at the start, and again after a refusal. Once
  it settles, the service carries over each key that has a sandbox on an older image, when its kind
  has a `carryOver`, with nobody waiting. A key with no sandbox gets none.
- A carry-over starts only while the old sandbox sleeps, or a late write and the open pages would be
  lost. Until it starts, each open shares the old sandbox and never waits for the move.
- The new sandbox takes over only after the whole copy, and sleeps when nobody has it open.
- Each command that a carry-over runs in either sandbox ends within 120 seconds. The whole copy has
  no limit, because a large disk takes minutes.
- An open waits for a carry-over that is under way. One with `whenMoving: 'refuse'` gets `null` at
  once, before its contacts are checked. The key's turn covers only the start of a carry-over and
  the switch to the new sandbox.
- A carry-over that fails leaves the old sandbox in use. The service tries again once somebody has
  used the old sandbox and it sleeps again, and at the next start. An open never starts a copy, so a
  page that keeps asking doesn't either.
- Once a `remove` commits, no carry-over starts for its key. The worker ends the running command of
  one under way and refuses the next. It waits at most 120 seconds for the copy to settle, then
  destroys both sandboxes. The switch commits only while the old sandbox is still the key's own, so
  the new one never takes over after a `remove`. It never waits inside the transaction.
- A kind with no `carryOver` loses its sandbox after 24 hours unused.
- Each call to the runtime ends within 120 seconds.
- `destroy` never waits behind another call for the same sandbox. The Docker runtime runs the calls
  for one sandbox in turn today, so a call that hangs also blocks its removal. `destroy` cuts in and
  ends that call.
- A kind that needs a network the runtime can't enforce stops the start, or keeps the kind closed
  when the host answers late.
- The host worker always runs, in a pause too. While the host answers, it pings once a minute. While
  the host doesn't, it pings after 1 second, doubling to 30.
- A `ping` that gets no answer within 5 seconds counts as a `HostSilentError`.
- `readHost` turns false on a `HostSilentError`, or when a call takes 120 seconds and the `ping`
  after it fails. One answer turns it true. A create that is slow or refused leaves it true.
- An open while `readHost` is false is still tried. Before the host has ever answered, it fails at
  once.
- While `readHost` is false, the conversation's turn waits with `sandbox-host`, and a script waits
  too.
- An image that the host refuses never stops the start. `healthCheck` names it, nixie tries it
  again, and every other image works. An image with no digest still stops the start.
- `healthCheck` answers from memory. It isn't ready while `readHost` is false, while the host
  refuses any image, or while the last open of a persistent sandbox failed, such as the
  conversation's. Its reason names the image or the kind, and holds no error text.
- A sandbox whose count of memory kills has risen logs one line, with its kind. The service reads
  the count before a sleep or a destroy, and waits at most 2 seconds for it.
- When what a sandbox holds must go with a forget, its feature calls `remove` in the write that
  handles the forget.
- Code that a model wrote, and pages from outside, never run in nixie's own process.

| Runs in a sandbox                                     | v1  | v2                                                                                              |
| ----------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------- |
| Code that the assistant runs                          | yes | yes                                                                                             |
| Requests to a model, and reading its answers          | yes | yes, small asks too                                                                             |
| The assistant's browser and desktop                   | yes | yes                                                                                             |
| Fetching a page                                       | yes | yes, and the HTML of a mail, packages for a wall screen, and a skill's file at a public address |
| Drawing a page to a picture                           | yes | yes, and the preview of a wall screen                                                           |
| A script the assistant writes against nixie's actions | no  | yes                                                                                             |

### What arrives in the middle

| Arrives                  | Storage                                             | Settings and versions                                                  | Search                                                                    | Sandboxes                                                                   |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| a forget                 | The write commits, then `scrub` runs and is retried | An erased setting reads as its default, an erased version as forgotten | drops the subject at the commit. A vector still being made is thrown away | go on, unless the feature removes them                                      |
| a pause                  | goes on                                             | goes on                                                                | encoding goes on                                                          | open ones go on. The clean-up waits, and asking for the host goes on        |
| a crash or restart       | The cut transaction is gone whole                   | nothing in memory to lose                                              | indexes refill from the log, and stored vectors load                      | disposable ones are destroyed, persistent ones go to sleep with their files |
| a silent host or encoder | none                                                | none                                                                   | answers by words, and says so                                             | The open fails, within 120 seconds. `readHost` turns false                  |
| the same request twice   | the kernel gives the first result                   | the second is `stale`, or `unchanged`                                  | the same answer                                                           | one persistent sandbox, or two disposable ones                              |
| an older store           | runs the missing migrations, in one transaction     | old shapes still parse, or read as the default                         | vectors of another encoder are made again                                 | an old image is carried over once the host takes the new one                |

## Contracts shared with other pieces

| Contract                                                             | Owner                                   | Who uses it                                                                                                   |
| -------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `open` for an attempt, a step or an action, `opened`, `GuestProxies` | [sandbox network](./sandbox-network.md) | sandboxes builds it                                                                                           |
| `HealthCheck`                                                        | [kernel](./kernel-actions.md)           | sandboxes gives `healthCheck` to [health](./health-and-logs.md)                                               |
| `readHost`                                                           | sandboxes                               | the conversation's turns, [scripts](./scripts.md), and the distribution when it words the code tool's refusal |
| `writeCopy` and the copy marks                                       | storage                                 | [backup and health](./backup-and-health.md)                                                                   |
| Stored shapes and the saved stores                                   | [stored shapes](./stored-shapes.md)     | settings and versions                                                                                         |

## Decisions

- **Search is one service, and each feature owns what it derives.**
  [0073](../../decisions/0073-search-sits-beside-events.md)
- **Settings and secrets are two stores.**
  [0076](../../decisions/0076-settings-and-secrets-are-two-stores.md)

## Designer's calls and assumptions

- **`readHost` replaces `readIsHostReady`.** The old call stays true once the host has answered, so
  a host that stops later would look healthy.
- **The keyword index stays in memory, so each start replays the log.** With 50,000 messages that
  took about 4 seconds, against 37 ms without the index, and 33 MB more heap. A common word took up
  to 167 ms to find, and a rare one about 25 ms. Turned down: a full-text table on disk, because it
  is a readable copy of what the log seals.
- **Vectors are stored, because making them is the slow part.** On a store of about 36,000 records,
  opening the words took 3.6 seconds and making the vectors again about 60.
- **A ping each minute, whether or not a sandbox is in use.** Turned down: learning it from the next
  use, because a turn that waits for the host never makes that use.

## Accepted risks

- **A search just after a start misses matches by meaning.** The result says `rebuilding`, and the
  next search is whole once the vectors load.
- **The first connection from inside a sandbox may be refused once after its host put it to sleep.**
  imp ends an idle forward after about a minute, and the adapter opens it again at the next command.
  A retry works.
- **A host that fails shows as ready for up to a minute.** Whoever opens a sandbox in that minute
  sees the failure first.
- **After a failed carry-over, the computer works on its old image until it next sleeps.** A live
  view left open keeps it awake. The log names the failure, and closing the view lets the copy run
  again.

## Builder decides

- How each adapter tells a host that is unreachable from one that refused.
- The wording of each reason.

## Out of scope

- New runtimes, encoders and engines.
- A settings page, which each feature's web module owns.

## Build order

1. `ping` and `HostSilentError` in each runtime adapter.
2. The host worker and `readHost`, and the callers of `readIsHostReady`.
3. The refused image, and `healthCheck`.
4. The line for a memory kill.
5. `takeImage`, the carry-over that starts by itself, and `whenMoving`.

The builder writes these tests first:

- The host answers at the start and then goes away. `readHost` turns false within a minute, and true
  within 30 seconds of the host's return, with no feature opening a sandbox.
- A create that is slow on a host that answers its ping leaves `readHost` true.
- nixie starts with one image refused and one accepted, and a sandbox of the second opens.

## Done when

- The first tests pass, and each v1 test in the table passes in v2, under a v2 name.
- A turn that waited for the host goes on by itself when the host returns.
- When a persistent sandbox can't open on a host that answers, `healthCheck` isn't ready until one
  opens.
- A page opened by one act is still there for the next, within `idleMs`.
- `healthCheck` names a refused image, and turns ready once the host takes it.
- With an old sandbox and a new image, the carry-over ends with no open. A `remove` while the new
  sandbox is still being made leaves no sandbox.
- A copy of many short commands that takes longer than 120 seconds still finishes.
- While somebody has the old sandbox open, a second open shares it at once, and the carry-over
  starts after both close and it sleeps.
- On Docker, a sandbox whose `open` never settles is still destroyed.
- `readIsHostReady` is gone from the repo.
