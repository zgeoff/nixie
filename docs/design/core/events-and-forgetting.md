# Events and forgetting

- **Decision records:** [0072](../../decisions/0072-forget-is-narrow.md),
  [0074](../../decisions/0074-short-ids-are-global.md)

nixie keeps everything it knows as events in one log, and rebuilds each feature's tables from them.
Forgetting has three gaps today: it can leave a quote or a copy of a copy behind, a feature that is
broken or left out can block it, and it is the only way for a feature to drop old words. In this
design a forget follows every copy to its end and always finishes, and a feature can drop its own
words without a forget.

The log itself, its keys, projections, rebuilds, short IDs, import and export are built, and
[the event log](../../architecture/event-log.md) describes them. This design covers what changes.
[Stored shapes](stored-shapes.md) covers how a feature changes what it has stored, and how nixie
opens an older store.

## Shape

One case shows how each copy ends. nixie fetched a page, an action read it, and the action's result
holds its words. You kept that result in a moment, and quoted it in a message to a task.

```mermaid
flowchart LR
  drop["tx.dropWords(page)"] -->|erases| page[the page's words]
  expiry[yearly expiry] -->|erases| result[the action's result]
  expiry -->|follows quotes| quote[a quote of the result]
  forget["tx.forget(page)"] -->|erases| page
  forget -->|follows recorded reads| result
  forget -->|follows quotes| quote
  forget -->|follows copies| kept[the copy in the moment]
```

## Behaviours

Each v1 test named here is ported with the behaviour, reworded for v2's names.

| What v1 does                                                          | v2      | v1 test to carry across, or the reason for a change                                                                                                   |
| --------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rebuilds the same rows from the log, also after a key is gone         | kept    | `it folds the same rows after a record key is gone`. Queued sends break it today, so step 1 of the build order comes first                            |
| Runs a forget as a resumable job with a started and a finished record | changed | The words go in one transaction, so no forget is ever half done. File bytes and the scrub follow, and are retried                                     |
| Finishes a forget that a crash cut short                              | kept    | `it leaves nothing open after a finished erasure`                                                                                                     |
| Runs one forget once when two arrive together                         | kept    | `it runs one forget once when two retries of it run at the same time`                                                                                 |
| Leaves a forget open when a step of it fails                          | changed | A fault in a feature no longer stops a forget                                                                                                         |
| Removes the keys of model transcripts on a forget                     | changed | Forget is narrow, and leaves text the model wrote. The agent starts a transcript again when what it read is forgotten                                 |
| Never clears a transcript because a result expired                    | changed | The agent opens a new transcript once a year-old result it holds expires, so the expired words go everywhere. The old words are lost to it either way |
| Refuses to forget a queued action that has not run                    | changed | v2 withdraws its question and drops its send, so you don't have to cancel first                                                                       |
| Checks what a forget removes both before it asks and when it runs     | kept    | `it refuses at run time what became unremovable after the ask, with the same sentence`                                                                |
| Answers a forget with the ID and kind, never the text                 | changed | v2 answers with counts, and never the text                                                                                                            |
| Drops old web pages and keeps the results that read them              | kept    | Built here as `tx.dropWords`                                                                                                                          |
| Shows a forgotten text and an expired one apart in an export          | kept    | `it leaves an expired text as a gap with its own reason and still finishes`                                                                           |
| Gives each record one short ID for good                               | kept    | `it keeps the short ID of a record beside its payload`                                                                                                |
| Tells you when a forget has reached the backups                       | kept    | [Backup](backup-and-health.md) owns the answer. This piece gives it the position of the last forget                                                   |

## Contracts

### Forgetting, dropping and expiring

```ts
const forgotten = await tx.forget(page);
// → { erasedEvents: 1, erasedResults: 2, withdrawnQuestions: 0, abandonedSends: 0 }

const dropped = await tx.dropWords(page); // → 1, how many events lost their words
```

```ts
// The kernel module. tx.forget is built, and also takes a call as kernel-actions.md says.
interface WriteTx<S extends Scope> {
  // …existing members
  // Erases the words of the subject's own events. Not a forget: results, copies and quotes stay, no
  // work is cut off, the short ID still resolves, and a later forget still finds what read it.
  dropWords: (subject: OwnSubject<S>) => Promise<number>;
}

interface ReadTx<S extends Scope> {
  // …existing members
  readLastForgetSeq: () => Promise<number>; // the log's position. 0 when nothing was ever forgotten
}

interface Worker<S extends Scope> {
  // …existing fields
  wakesOn?: {
    kinds?: readonly string[];
    subjectTypes?: readonly string[];
    forgets?: true; // any forget of any feature's subject, and never an expiry or a drop
  };
}

interface FailingEntry {
  // …existing fields
  needsRebuild?: true; // a projection that skipped an event, until a start rebuilds it in full
}
```

```ts
// The events module.
type WhyErased = 'forget' | 'expiry' | 'dropped';

// PayloadOpened, and the payload of the envelope that a projection's forget gets, once erased.
type ErasedPayload = { kind: 'erased'; why: WhyErased };

interface MemoryProjection {
  // …existing members
  clear: () => void; // drops everything it holds. Must not throw
}
```

### Copies

```ts
// A copy you chose to keep. It outlives the expiry of the result.
await tx.append({
  kind: 'moments.recorded',
  subject: moment,
  references: [{ role: 'copies', target: { type: 'kernel.action', id: actionID } }],
  payload: { words },
});

// A quote that lives only as long as the result: the same, with the role 'quotes'.
// A forget of the action, or of anything the action read, takes both.
```

## Constraints

### What a forget reaches

- A forget walks from the subject to everything that copies it, quotes it, or was copied from it,
  and to the result of each action that drew on it. It goes on from each of those to the end.
- The walk passes through an event whose words are already gone, whatever took them.
- The walk goes on from a subject only when every event of that subject is reached or already
  erased. A copy of a subject that keeps other events may copy only those, so it stays.
- A damaged record that the walk reaches is erased like any other.
- A queued send of each action that the walk reaches or that read a reached subject is dropped, and
  its question withdrawn.
- It all goes in one transaction. File bytes and the scrub go after the commit, and a sweep finishes
  what a crash left.
- `kernel.forget` refuses a subject the log doesn't hold, and a subject of the kernel's own other
  than an action. It checks before it asks and again when it runs, and says the same both times.

### Why an event's words are gone

- Each erased event holds one reason, in a column of the log. No code works a reason out from an
  actor.
- A forget covers the events it reaches whose words were dropped or expired, and changes their
  reason to `forget`. Nothing changes `forget` to another reason.
- A forget that covers no event writes nothing and wakes nobody. A second forget is such a one.
- When the reason changes, each projection's `forget` runs again for the event, so live rows and
  rebuilt rows match.
- A projection that must still list a subject after a drop keeps its row when `why` is `dropped`.
  Any other projection treats every reason alike.
- The migration that adds the column gives older erased events `expiry` when the expiry's actor
  erased them, and `forget` otherwise. An export writes the reason in `erased_by`.

### When a feature is broken or left out

- When a feature's `forget` throws, the log undoes that projection's rows alone, rebuilds the
  projection in the same transaction, and the forget goes on.
- That rebuild skips each event it can't open, read or forget, and marks the projection. `Status`
  lists it at once with `needsRebuild`.
- When a feature is left out, the log erases, and marks its projections. They are rebuilt when the
  feature comes back.
- Each start rebuilds a marked projection, and skips in the same way. The mark goes when nothing was
  skipped. Only a rebuild that a new version of the projection caused can refuse a start.
- When an index in memory throws from `forget`, the log calls `clear` and stops feeding it. It then
  finds nothing until the next start, and never shows forgotten words.
- The kernel's own projections get no such pass. A fault there fails the forget, and nothing
  changes, because later forgets find their way by those rows. A failure of the store does the same.
- An expiry leaves a record whose `forget` throws, and reports it.
- A projection's tables never hold a person's words. This is what makes the rules above safe.

### Dropping and expiring

- `dropWords` takes only a subject of the calling feature, and never an action. It leaves a damaged
  record alone.
- A subject whose words were all dropped reads as present: `readSubjectState` says `present`,
  `readIsErased` says false, and its short ID resolves. One event gone for another reason, with no
  words left, makes it read as erased.
- The feature says that dropped words were removed for room, and never that they were forgotten.
- The secrets service drops the old value when it renews a sign-in by itself. A value that you
  change, lock or remove is forgotten.
- `readLastForgetSeq` and `wakesOn.forgets` ignore an expiry and a drop. `readLastForgetSeq` reads
  one row, however long the log is.

### Restores

- A restore joins the copy's data with the newest keys, so what you forgot since stays forgotten.
- At the first start of a restored store, each event whose key is gone counts as forgotten, and
  moves the last forget's position. So the next backup is due, and no older set passes for clean.
- That start then drops the send and withdraws the question of each action that lost its own words,
  before it counts any send as possibly gone. nixie never asks about a card with no words.
- With no live store, a restore uses the copy's own keys. It warns that later forgets come back.
- A forget after a good start reaches every upgrade copy, because their keys are gone by then.

### What arrives in the middle

| Arrives                  | A forget                                                                                 | The hourly round of the expiry                                  |
| ------------------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| a forget                 | The second waits for the first transaction, then finds less to erase                     | Each batch is one transaction, so the expiry skips what is gone |
| a pause                  | Runs. A pause holds outside work, and never holds a forget                               | Runs                                                            |
| a crash or restart       | Before the commit nothing changed. After it, start finishes the scrub and the file bytes | The next hour goes on from what is left                         |
| a silent outside service | None is called. Work that read the words is cut off, and its answer is dropped           | None is called                                                  |
| the same request twice   | An action's key makes it run once                                                        | A result goes once                                              |
| an older store           | Erases an event of any shape, because it never opens the payload                         | The same                                                        |

A drop behaves as a forget does here, except that it cuts off no work.

### What a forget leaves on purpose

- The envelope: the kind, time, actor, references, short ID and `clear`. No personal words go there.
- The fact that an action ran or a send left, with its tool name and outcome in `clear`.
- A short ID that nothing else ever takes, and that resolves to "not found".
- Words the model wrote itself, such as a summary, and what a model provider or a website holds.
- Exports and backups made earlier, until newer ones replace them. A sign-in's old token stays there
  too after a renewal.
- A copy whose link a damaged record hid. The answer then has `mayLeaveQuotes`, and nixie says so.

## Contracts shared with other pieces

| Contract                                        | Owner                              | Who uses it                                                                                                      |
| ----------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `tx.forget` of a call in the feature's own work | [actions](kernel-actions.md)       | the conversation and tasks                                                                                       |
| `tx.dropWords`, `wakesOn.forgets`               | the kernel                         | the web feature, secrets and backup                                                                              |
| `readLastForgetSeq`                             | the kernel                         | backup compares it with the position a set was copied at. A page compares it after any feature's forget          |
| `step.forgotten(sinceSeq)`                      | [threads](threads-and-triggers.md) | a call or a turn that must stop at a forget. It takes a position from `readLastForgetSeq`                        |
| `describeForget(subject, read)`                 | [the web client](web-client.md)    | gives the lines to show, and `forget: { operation, input }` when another call must run in place of the plain one |
| A send that a forget reaches                    | [sends](sends.md)                  | says what happens to one that is out, or may have gone                                                           |

**A file that a code run made.** The file's event copies the code run. A forget of the code run
takes the file too, and a forget of the file alone leaves the code run and its result. So
`describeForget` answers with the call that forgets the code run.

## What other pieces asked for

| Need                                                                  | Answer                                                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Erase a feature's own words and keep the results that read them       | Provided as `tx.dropWords(subject)`, in place of `tx.expire`. The yearly expiry already has that word                            |
| A kept copy that outlives the expiry and goes with its source         | Built. The role `copies` does it                                                                                                 |
| A stored event that may change shape after a release                  | Provided in [stored shapes](stored-shapes.md)                                                                                    |
| A wake on every erasure, the newest erasure, and where a forget ended | Provided as `wakesOn: { forgets: true }` and `readLastForgetSeq()`. An erasure would count the hourly expiry                     |
| Old events added to a store in use                                    | Refused. They would break the order of the log, and every projection reads in that order. The import runs once, on a fresh store |

## Decisions

- **A forget is narrow.** It follows recorded links, and never chases words the model wrote.
  [0072](../../decisions/0072-forget-is-narrow.md)
- **The kernel mints short IDs, one per subject for all of nixie.**
  [0074](../../decisions/0074-short-ids-are-global.md)

## Designer's calls and assumptions

- **A broken or missing feature never blocks a forget.** Your wish to forget matters more than a
  feature's rows, which hold no words. Turned down: today's refusal, which asks you to install a
  feature again before you can forget.
- **A broken projection is rebuilt at once.** A stale row can still start work, such as a timer that
  comes due and fails again and again. The cost is one slow forget.
- **Dropping words isn't a forget.** nixie does it to save room, so it must not tell a task that you
  removed something, end a call or make a backup due.
- **You can forget an action, and none of the kernel's other records.** Holds, questions and rulings
  hold no words that don't go with their action.

## Accepted risks

- **After a restore, words that were dropped or expired since the copy read as forgotten.** The
  restore knows only that the key is gone. You see "forgotten" on an old page, and can fetch it
  again.
- **A projection that skipped an event lacks its row.** nixie shows the fault in `Status`, and tries
  again at each start.

## Build order

1. Test that `kernel_sends` is the same live and rebuilt after a queued send is erased. Its
   projection does nothing in `forget`, so by reading, the rebuilt row is missing. Write the row
   from `clear`.
2. Add the reason: the column and its migration, the reads, the envelope and the export.
3. Make the forget one walk that follows quotes and passes through what is gone. Add `dropWords`,
   and the refusals of `kernel.forget`. Move the renewal of secrets to `dropWords`.
4. Add `readLastForgetSeq` and `wakesOn.forgets`.
5. Let a forget pass a broken or missing feature, with `needsRebuild` and `clear`. Reverse the tests
   that expect a refusal when a projection is missing.
6. Settle lost keys at the first start of a restored store.
7. Update [the event log](../../architecture/event-log.md), which describes the refusals.

## Done when

- [ ] Forget a page: a message that only quotes a result drawn from it is gone, and so is a copy of
      a copy, and a copy whose middle link was dropped or expired.
- [ ] Drop a page, then forget it: the result that read it stays, then goes. The export says
      `dropped`, then `forget`. At each step the page's row is the same live and rebuilt.
- [ ] A second forget writes no event and wakes no worker.
- [ ] A renewed sign-in leaves `readLastForgetSeq` where it was. A changed password moves it.
- [ ] A forget finishes with a feature that throws, and with one that is left out. The fault shows
      in `Status` at once, and is gone after a start with the feature fixed.
- [ ] With a damaged record beside the forgotten one, nixie still starts after either of those.
- [ ] A timer whose projection threw during a forget never comes due.
- [ ] A search whose index threw during a forget finds none of the forgotten words.
- [ ] Restore a copy taken before a forget dropped a mail: nixie asks nothing about the mail, and
      `readLastForgetSeq` is past the copy's position.
- [ ] Every row of a feature's tables is the same live and rebuilt, on the log that these tests
      leave.

## Builder decides

- Where the last forget's position is kept, such as a one-row table of the kernel.
- The wording of each refusal, and the names of internal functions, files and tests.

## Out of scope

- When a backup is made, and when a forget has left storage. [Backup](backup-and-health.md) owns
  both.
- What the page says before and after a forget.
- Replacing the root key.
