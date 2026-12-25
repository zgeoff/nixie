# Events and forgetting

- **Decision records:** [0072](../../decisions/0072-forget-is-narrow.md),
  [0074](../../decisions/0074-short-ids-are-global.md)

nixie keeps everything it knows as events in one log, and rebuilds each feature's tables from them.
A forget is narrow and best effort. It takes the item, what nixie itself copied from the item, and
the results of the actions that opened it. It never spreads to other things you have, and it may
leave words behind. It always finishes, also when a feature is broken or left out, and a feature can
drop its own words without a forget.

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
  forget -.->|leaves| kept[the copy in the moment]
  forget -.->|leaves| input[what the action was asked]
```

## Behaviours

Each v1 test named here is ported with the behaviour, reworded for v2's names.

| What v1 does                                                             | v2             | v1 test to carry across, or the reason for a change                                                                                                   |
| ------------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rebuilds the same rows from the log, also after a key is gone            | kept           | `it folds the same rows after a record key is gone`. Queued sends break it today, so step 1 of the build order comes first                            |
| Runs a forget as a resumable job with a started and a finished record    | changed        | The words go in one transaction, so no forget is ever half done. File bytes and the scrub follow, and are retried                                     |
| Finishes a forget that a crash cut short                                 | kept           | `it leaves nothing open after a finished erasure`                                                                                                     |
| Runs one forget once when two arrive together                            | kept           | `it runs one forget once when two retries of it run at the same time`                                                                                 |
| Leaves a forget open when a step of it fails                             | changed        | A fault in a feature no longer stops a forget                                                                                                         |
| Removes the keys of model transcripts on a forget                        | changed        | Forget is narrow, and leaves text the model wrote. The agent starts a transcript again when what it read is forgotten                                 |
| Never clears a transcript because a result expired                       | changed        | The agent opens a new transcript once a year-old result it holds expires, so the expired words go everywhere. The old words are lost to it either way |
| Refuses to forget a queued action that has not run                       | changed        | v2 withdraws its question and drops its send, so you don't have to cancel first                                                                       |
| Checks what a forget removes both before it asks and when it runs        | kept           | `it refuses at run time what became unremovable after the ask, with the same sentence`                                                                |
| Answers a forget with the ID and kind, never the text                    | changed        | v2 answers with counts, and never the text                                                                                                            |
| Drops old web pages and keeps the results that read them                 | kept           | Built here as `tx.dropWords`                                                                                                                          |
| Shows a forgotten text and an expired one apart in an export             | kept           | `it leaves an expired text as a gap with its own reason and still finishes`                                                                           |
| Gives each record one short ID for good                                  | kept           | `it keeps the short ID of a record beside its payload`                                                                                                |
| Tells you when a forget has reached the backups                          | kept           | [Backup](backup-and-health.md) owns the answer. This piece gives it the position of the last forget                                                   |
| Shows the assistant a number for each message and notice, such as `#104` | changed, built | You and the assistant share one short ID for each message, as [0074](../../decisions/0074-short-ids-are-global.md) says. A notice shows no ID         |

## Contracts

### Forgetting, dropping and expiring

```ts
const forgotten = await tx.forget(page);
// → { erasedEvents: 1, erasedResults: 2, withdrawnQuestions: 0, abandonedSends: 0 }
// It gives no position in the log. readLastForgetSeq does.

const dropped = await tx.dropWords(page); // → 1, how many events lost their words
```

```ts
// The kernel module. tx.forget is built, and also takes an action as actions.md says.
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

// One entry of a feature's `subjects`.
interface SubjectDecl {
  shortIDPrefix: string;
  // 'never': only its owner can end it, and nobody forgets it, such as a session or a passkey.
  // 'widens': forgetting it lets nixie do more, as forgetting a deny does. 'plain': neither.
  forget: 'plain' | 'never' | 'widens';
}

interface FailingWorker {
  // …existing fields
  needsRebuild?: true; // a projection that skipped an event, until a start rebuilds it in full
}
```

```ts
// The events module.
type WhyErased = 'forget' | 'expiry' | 'dropped';

// PayloadOpened, and the payload of the envelope that a projection's forget gets, once erased.
type ErasedPayload = { kind: 'erased'; why: WhyErased | null }; // null: imported already erased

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
  copies: [{ type: 'kernel.action', id: actionID }],
  payload: { words },
});

// A quote that lives only as long as the result: copies: [], with the action in references, in the
// role 'quotes'.
// A forget of the action takes both. A forget of an item that the action opened takes the quote.
```

An event with a payload doesn't compile without `copies`. Write `[]` only when every word is the
subject's own, a quote, or text that the model wrote, which
[a forget never chases](../../decisions/0072-forget-is-narrow.md). Name the item itself in `copies`
when an event copies its words, because a forget follows one link. Use `quotes` for a line that
shows a result or a message to a model or a thread. To check what a forget takes, call
`forgetAndReadTraces` from `@heynixie/kernel/test-utils` with words that only the item, its own
copies and the results that opened it hold.

## Constraints

### What a forget reaches

- A forget takes the item's own events and each event that names the item in `copies`. A copy of a
  copy stays. For imported history it also takes the records that those events were copied from, and
  the imported copies of them.
- It takes the lines that quote any of these to a model or a thread, and the lines that quote those.
  It goes on from a subject only when every event of that subject is reached or already erased.
- Of an action that opened the item or a copy, it takes the result, the outcome of its send and its
  card, with the lines that quote them. What the action was asked, what it made and each copy kept
  of its result stay.
- Of an action that wrote the item, it takes the whole record, because the input holds the item's
  own words. `writes` on `kernel.action-settled` names what an action wrote. A refused or failed
  action wrote nothing, so its input stays.
- It never goes on to an action that only read one of those results, so one forget can't empty the
  rest of nixie.
- The walk passes through an event whose words are already gone, whatever took them.
- A damaged record that the walk reaches is erased like any other.
- A send of each action that the forget reaches ends as [sends](sends.md) says, and its question is
  withdrawn. An attempt under way runs to its end. What the send was to say stays.
- It all goes in one transaction. File bytes and the scrub go after the commit, and a sweep finishes
  what a crash left.
- An answer that approved an action holds a copy of its result, so the answer's own result goes with
  that result.
- `kernel.forget` refuses a subject the log doesn't hold, and a subject of the kernel's own other
  than an action. It also refuses a subject declared with `forget: 'never'`, and names the feature
  that can end it. A start that leaves that feature out doesn't know of the rule, so you can then
  forget each record that the feature left behind. It checks before it asks and again when it runs,
  and says the same both times.
- A forget takes a tap only when it widens access, which the feature that owns the subject declares
  with `forget: 'widens'`. Each [rule](rules.md) is declared so, and so are the task limits, because
  forgetting the limits leaves each task with none.
- A thread's wait for something that was forgotten ends within a minute, and
  [threads](threads-and-triggers.md) ends it.

### Why an event's words are gone

- Each event that nixie erased holds one reason, in a column of the log. No code works a reason out
  from an actor.
- An event imported as already erased has none. It reads as forgotten, its `erased_by` in an export
  is null as today, and it doesn't move the last forget's position.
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
- Before a feature ends something for good because rows are gone, it asks `readIsWhole` in the same
  write. It names the projections whose rows decide, and the answer is no while one of them is
  marked, because a missing row may come back.
- When an index in memory throws from `forget` while nixie runs, the log calls `clear` and stops
  feeding it. It then finds nothing until the next start, and never shows forgotten words.
- In the replay at a start, the log skips and reports an event that is damaged or whose `forget`
  throws, and goes on feeding the index. The replay never gave the index that event's words.
- The kernel's own projections get no such pass. A fault there fails the forget, and nothing
  changes, because later forgets find their way by those rows. A failure of the store does the same.
  When `forget` throws for an event that lost its `clear` part, the row stays as it was and the
  forget goes on, so you can still forget a damaged record.
- An expiry leaves a record whose `forget` throws, and reports it.
- A projection's tables never hold a person's words. This is what makes the rules above safe.

### Dropping and expiring

- `dropWords` takes only a subject of the calling feature, and never an action. It leaves a damaged
  record alone.
- A subject whose words were all dropped reads as present: `readSubjectState` says `present`,
  `readIsErased` says false, and its short ID resolves. One event gone for another reason, with no
  words left, makes it read as erased.
- The feature says that dropped words were removed for room, and never that they were forgotten.
- The secrets service drops the old value when it renews a sign-in by itself. It forgets the old
  value when you change, seal, unseal or remove a secret. The vault forgets the old copy when you
  make a new recovery copy or remove a passkey's copy of the lock.
- `readLastForgetSeq` and `wakesOn.forgets` ignore an expiry and a drop. `readLastForgetSeq` reads
  one row, however long the log is.

### Restores

- A restore joins the copy's data with the newest keys, so what you forgot since stays forgotten.
- At the first start of a restored store, each event whose key is gone counts as forgotten, and
  moves the last forget's position. So the next backup is due, and no older set passes for clean.
- That start then ends the send, and withdraws the question, of each action that lost its own words.
  It does so before any send is probed or asked about, and nixie never shows a card with no words.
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
- Words the model wrote itself, such as a summary, a script or the input of an action that only
  opened the item, and what a model provider or a website holds.
- What a send was to say.
- The input of an action that wrote nothing to the item, such as an edit of a note that was refused
  or still waits, also when you typed it. Its card and its result go.
- The words that a prompt was built from, such as your persona, in the transcripts that opened with
  it and in the kept copies of their requests. A turn under way keeps its prompt to its end. The
  next turn opens a new transcript, with a prompt that leaves the words out.
- The name of a file in a tool result that listed a message with the file, when you forget the file
  alone.
- A copy of a copy, such as a message in which nixie sent back a photo that another message brought.
  The photo goes with the message that brought it, and the second message stays without it.
- A copy that you kept of a result, such as a moment's.
- Exports and backups made earlier, until newer ones replace them. A sign-in's old token stays there
  too after a renewal.
- The result of an action that read only another action's result, or a copy of it. You can forget
  that action by itself.
- A copy whose link a damaged record hid. The answer then has `mayLeaveQuotes`, and nixie says so.

## Contracts shared with other pieces

| Contract                                           | Owner                                    | Who uses it                                                                                                        |
| -------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `tx.forget` of an action in the feature's own work | [actions](../../architecture/actions.md) | the conversation and tasks                                                                                         |
| `tx.dropWords`, `wakesOn.forgets`                  | the kernel                               | the web feature, secrets and backup                                                                                |
| `readLastForgetSeq`                                | the kernel                               | backup compares it with the position a set was copied at. A page compares it after any feature's forget            |
| `step.forgotten(sinceSeq)`                         | [threads](threads-and-triggers.md)       | a phone call or a turn that must stop at a forget. It takes a position from `readLastForgetSeq`                    |
| `describeForget(subject, read)`                    | [the web client](web-client.md)          | gives the lines to show, and `forget: { operation, input }` when another action must run in place of the plain one |
| A send that a forget reaches                       | [sends](sends.md)                        | says what happens to one that is out, or may have gone                                                             |

**A file that a code run made.** The file's event copies the code run. A forget of the code run
takes the file too, and a forget of the file alone leaves the code run. So `describeForget` answers
with the action that forgets the code run.

**A file that a code run read.** The code run's event quotes each file that it read, so a forget of
such a file, or of the code run that made it, takes what this code run printed. The files that the
code run made stay, and may still hold the words. The confirmation says so, and you can forget those
files, or the code run, by themselves.

## Decisions

- **A forget is narrow.** It takes an item, its copies and the results that opened it, by recorded
  links. It never chases words the model wrote. [0072](../../decisions/0072-forget-is-narrow.md)
- **The kernel mints short IDs, one per subject for all of nixie.**
  [0074](../../decisions/0074-short-ids-are-global.md)

## Designer's calls and assumptions

- **A broken or missing feature never blocks a forget.** Your wish to forget matters more than a
  feature's rows, which hold no words. Turned down: today's refusal, which asks you to install a
  feature again before you can forget.
- **A broken projection is rebuilt at once.** A stale row can still start work, such as a timer that
  comes due and fails again and again. The cost is one slow forget.
- **The record of the action that wrote an item goes with the item.** Every item is written by an
  action, so without this a forgotten note could still be read in activity, word for word. Turned
  down: erasing the input of each action that opened the item, which reaches other work.
- **Dropping words isn't a forget.** nixie does it to save room, so it must not tell a task that you
  removed something, end a call or make a backup due.
- **You can forget an action, and none of the kernel's other records.** Holds, questions and rulings
  hold no words that don't go with their action.
- **A subject's declaration says that it can't be forgotten.** Turned down: a hook that the feature
  answers for each subject, because no feature decides case by case.
- **Nothing adds old events to a store in use.** They would break the order of the log, and every
  projection reads in that order. The import runs once, on a fresh store.

## Accepted risks

- **Words of a forgotten item can stay in what the model wrote or in a copy of a copy.** You find
  them when you read that record, and can forget it by itself.
- **After a restore, words that were dropped or expired since the copy read as forgotten.** The
  restore knows only that the key is gone. You see "forgotten" on an old page, and can fetch it
  again.
- **A projection that skipped an event lacks its row.** nixie shows the fault in `Status`, and tries
  again at each start.
- **A projection whose `reset` throws keeps its old rows.** They hold no words, and `Status` lists
  the projection. An old row can still start work, which then fails because its words are forgotten.
- **After a restart without a feature, `Status` no longer lists its marked projections.** Nothing
  reads their rows while the feature is left out. The marks stay, so nixie still rebuilds the
  projections when the feature comes back.

## Build order

1. Test that `kernel_sends` is the same live and rebuilt after a queued send is erased. Its
   projection does nothing in `forget`, so by reading, the rebuilt row is missing. Write the row
   from `clear`.
2. Add the reason: the column and its migration, the reads, the envelope and the export.
3. Make the forget follow `copies` one step and `quotes` to their end, and pass through what is
   gone. It finds the actions that wrote or opened the item once, and never the readers of a result.
   Add `dropWords`, and the refusals of `kernel.forget`. Move the renewal of secrets to `dropWords`.
4. Add `readLastForgetSeq` and `wakesOn.forgets`.
5. Let a forget pass a broken or missing feature, with `needsRebuild` and `clear`. Reverse the tests
   that expect a refusal when a projection is missing.
6. Settle lost keys at the first start of a restored store.
7. Update [the event log](../../architecture/event-log.md), which describes the refusals.

## First tests

Write each test before the step it belongs to. The last one passes on today's code, and guards it.

- `it rebuilds the same send row after a queued send is forgotten`
- `it erases a message that only quotes a result drawn from the forgotten page`
- `it leaves a copy of a copy`
- `it keeps the result of an action that read only another action's result`
- `it keeps the input of an action that opened the item, and takes that of the one that wrote it`
- `it finishes a forget when a projection throws, and starts with a damaged record beside it`
- `it asks nothing after a restore about a mail that a forget dropped`
- `it keeps a copy after the result it copies expires, and after a forget of the result's source`

## Done when

- [ ] Forget a page: a message that only quotes a result drawn from it is gone. A copy of a copy
      stays, and so does the input of the action that opened the page.
- [ ] Forget a note: no read gives the words of the action that wrote it.
- [ ] Forget a file that a code run read: what the code run printed is gone, and each file it made
      still opens and can be forgotten by itself.
- [ ] Forget a page: the result of an action that read only another action's result stays.
- [ ] Drop a page, then forget it: the result that read it stays, then goes. The export says
      `dropped`, then `forget`. At each step the page's row is the same live and rebuilt.
- [ ] A second forget writes no event and wakes no worker.
- [ ] A forget of a session is refused, and the refusal names the feature that ends sessions.
- [ ] You tap to forget a rule that refuses or asks, or a rule in force that can't be read. You
      forget an allow, a retired rule or a note with no tap.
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
- [ ] Each v1 test named under Behaviours passes in its v2 form.

## Builder decides

- Where the last forget's position is kept, such as a one-row table of the kernel.
- The wording of each refusal, and the names of internal functions, files and tests.

## Out of scope

- When a backup is made, and when a forget has left storage. [Backup](backup-and-health.md) owns
  both.
- What the page says before and after a forget.
- Replacing the root key.
