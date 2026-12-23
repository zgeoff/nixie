# Threads and triggers

- Decision records: [0064](../../decisions/0064-capabilities-decide-reach.md),
  [0065](../../decisions/0065-a-cause-is-a-list-of-subject-references.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md),
  [0071](../../decisions/0071-a-narrow-agent-layer.md)

A thread is a line of work with an inbox, such as the conversation or one task, and a feature's
runner steps it when a message wakes it. A trigger is something a feature says can happen, such as a
mail arriving, and a wait is a thread's or a feature's request to hear of it. This design adds waits
that any thread can set for itself, arrivals found late, triggers that come and go, limits on a run,
and the words of a call.

## Shape

```mermaid
flowchart LR
  source[a feature that offers triggers] -->|fires in its commit| waits[waits]
  thread[any thread] -->|threads.wait| waits
  source -->|setForAsker| waits
  feature[a feature with waits of its own] -->|set| waits
  table[capabilities table] --> waits
  waits -->|a message| inbox[a thread's inbox]
  user[you] -->|a message| inbox
  inbox --> runner[the feature's runner]
  runner -->|act| kernel[the kernel]
```

## Behaviours

"Built" means that the code does it today. The tests named are v1's, to carry across.

### Waiting

| v1                                                                                                         | v2                                                                                                                                          | v1 test                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The conversation or a task waits for a mail or a text                                                      | kept                                                                                                                                        | `it wakes the conversation with the mail that a rule matches`, `it wakes the task that a rule names, and no other`                      |
| A wait can name another live task as the one to wake, and whoever may set waits can list and end another's | kept                                                                                                                                        | `#setWakeRuleInTransaction keeps rules with another target apart`                                                                       |
| The same match for the same target replaces the wait, and keeps its start and its last wake                | kept                                                                                                                                        | `#setWakeRuleInTransaction replaces a live rule with the same match and target in place`                                                |
| Setting a wait shows up to 20 matches of the last 10 minutes, and wakes for none of them                   | kept                                                                                                                                        | The wake-set tool's tests                                                                                                               |
| A window is 15 minutes when none is given, from 1 minute to 3,650 days, and never longer than the wait     | kept                                                                                                                                        | `wake-rules-config-schema.test.ts`                                                                                                      |
| The first match wakes at once. Later ones inside the window come together in one wake                      | changed: each arrives as its own message at once, can be read, and wakes the thread when the window ends. The owner chose separate messages | `#collectReadyWakes lets a rule that is not ready join the wake of a ready one`                                                         |
| Two waits of one target that match one arrival wake it once                                                | kept, built                                                                                                                                 | `it wakes a target once when 2 of its rules match`                                                                                      |
| News counts by when the host received it, so a late poll still wakes for mail that came before the end     | kept                                                                                                                                        | `it ignores mail that the host received at or after the rule expired`, `it ignores mail that the host received before the rule was set` |
| Ending a wait keeps what it already matched                                                                | kept                                                                                                                                        | `#runWakeFlush still wakes for the match of a rule that was cancelled`                                                                  |
| A finished task's waits end                                                                                | kept                                                                                                                                        | `it ends the rule of a task that ended, and wakes nothing`                                                                              |
| A forgotten account ends its waits and erases what they delivered                                          | kept, built for `copies`                                                                                                                    | `#eraseConnectionMailbox ends the rules of the connection and erases the text of its wakes`                                             |
| A source that is off keeps its waits, and they go on when it returns                                       | kept, built                                                                                                                                 | `#runWakeFlush keeps the held texts of a source that is off, and wakes with them once it is on`                                         |
| A sent mail sets a wait for its reply, for whoever sent it, for 7 days                                     | kept, `setForAsker` below                                                                                                                   | The sent-mail store's tests                                                                                                             |
| Mail and texts arrive during a pause and wake nobody until you resume                                      | kept, `runsWhileHeld: 'user'` below                                                                                                         | `it holds the clock through a pause and a spending stop and yields to queued input`                                                     |

### Threads

| v1                                                                                                                                            | v2                             | v1 test                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | --------------------------------------------------------- |
| Caps how often a task run may call one tool. A call that is refused, invalid or failed at once doesn't count, and one that waits for you does | kept                           | `check-call-caps.test.ts`, and a new one for the outcomes |
| Tells the model "This run has used its 3 calls to web.fetch."                                                                                 | kept, by the assistant's tools | None                                                      |
| Keeps a caller's words as yours, marked as dictated                                                                                           | kept                           | `write-heard-line`'s tests                                |
| Lets an address through the secret scan when you typed it in one of the thread's newest 50 messages, whole and not pasted                     | kept                           | `make-owner-typed-check.test.ts`, all 6                   |
| Tells the threads that may use a server's tools when those tools change                                                                       | kept                           | The tool-change notifier's tests                          |
| Shows an unsent message as delivered once the store has it                                                                                    | kept                           | The stored outbox's tests                                 |

## Contracts

### A thread waits for something

```ts
// Operations of the threads service. A thread gets them by a row in the capabilities table, as it
// gets threads.read. The conversation and tasks use the same three.
await act('threads.wait', {
  on: 'mail.arrived',
  match: { from: 'orders@shop.example' },
  until: '2026-05-04T18:00:00+01:00',
  windowMinutes: 30,
});
// → { waitID, isNew: true, recent: [{ atMs, text: 'Mail from orders@shop.example: …' }] }

await act('threads.list-waits', {});
// → [{ waitID, threadID, on, match, windowMinutes, until, setAtMs, lastWakeAtMs, canFire, broken }]
await act('threads.stop-wait', { wait: waitID }); // → { stopped: true }

// thread: another open thread to wake. Left out, the caller's own. You have none, so you name one.
type WaitInput = When & { thread?: string; until?: number; windowMinutes?: number };

// The distribution.
threads.create({
  // …existing
  waits: { windowMs: 15 * 60_000, recentMs: 10 * 60_000, recentCount: 20 }, // the defaults
  wordMessage, // the one the agent gets, so a recent match reads as its message would
});
```

### A feature's trigger

```ts
threads.triggers.offer<MailScope, typeof OFFERS>({
  offers: OFFERS,

  // What a new wait has just missed, newest first. Runs in the commit that sets the wait.
  readRecent: (tx, asked) => readMatchingMail(tx, asked),

  // Everything that happened before this has been found. Left out, that is now.
  readFoundUntilMs: (tx, asked) => readLastPollMs(tx, asked.match.account),
});

interface OfferOptions<S extends Scope, Offers extends TriggerMap> {
  // …existing: offers, checkWait, onWaitSet, readNextAtMs, onWaitStopped
  readRecent?(tx: ReadTx<S>, asked: AskedRecent<Offers>): Promise<readonly RecentOf<Offers>[]>;
  readFoundUntilMs?(tx: ReadTx<S>, asked: AskedWait<Offers>): Promise<number>;

  // Triggers that exist now and may be gone at the next read, by the name after the feature's.
  // The row "what mcp brings" lets a kind of thread hear them.
  brings?: () => TriggerMap;
}

type AskedRecent<Offers> = AskedWait<Offers> & {
  sinceMs: number;
  limit: number;
  onlyUses: readonly UseLimit[]; // leave out what these don't allow
};
type RecentOf<Offers> = {
  atMs: number;
  name: keyof Offers;
  value: MessageOf<Offers[keyof Offers]>;
  copies: readonly SubjectRef[];
};

await kit.uses.triggers.fire(tx.wired, 'arrived', {
  fromMs: text.sentAtMs, // the earliest it can have happened. Left out, it is atMs
  atMs: text.sentAtMs + 999, // the latest
  uses: [{ type: 'mail.account', id: accountID }], // what a wait must be allowed to use
  isMatch: (match) => isMailMatch(match, mail),
  message: { key: mail.id, value, copies },
});
```

### Whoever asked hears the answer

```ts
// Mail, in the write that records a sent mail.
const set = await kit.uses.triggers.setForAsker(tx.wired, tx.action, {
  key: `reply/${sentID}`, // the offering feature's own key
  name: 'arrived',
  match: { conversation: mailThreadID },
  untilMs: firstAttemptAtMs + options.replyWakeMs,
  windowMs: options.replyWindowMs,
  copies: [mailSubject, accountSubject],
});
// → { kind: 'set', waitID, recent } | { kind: 'refused', path, reason } | { kind: 'no-asker' }

await kit.uses.triggers.stopForAsker(tx.wired, `reply/${sentID}`);
```

The asker is the last thread in the action's cause. `no-asker` means that no thread asked, or that
the thread has finished.

### A feature's own waits

```ts
const set = await kit.uses.waits.set(tx.wired, {
  key: taskID,
  when: input.when,
  cause: tx.action.cause,
  onlyUses: tx.action.onlyUses, // now kept with the wait
  copies,
});

type SetWait =
  | { kind: 'set'; waitID: string; recent: readonly Recent[] } // it delivers none of them
  | { kind: 'refused'; path: 'on' | 'match' | 'windowMs' | 'untilMs'; reason: string };
type Recent = { atMs: number; type: string; value: JsonValue; copies: readonly SubjectRef[] };
```

The three ways to set a wait share one table. They differ only here:

|                        | `threads.wait`                                                                                                    | `setForAsker`                     | `waits.set`                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------ |
| Its key belongs to     | the woken thread: the trigger and the match are the key                                                           | the offering feature              | the waiting feature                                                      |
| Who hears              | the woken thread                                                                                                  | the asker                         | the thread `onFired` picks, or opens                                     |
| Checked at each firing | the woken thread's column of the capabilities table, its run's `operations`, what the setter may hear, `onlyUses` | the asker's column and `onlyUses` | the feature's column, `operations`, what the setter may hear, `onlyUses` |
| Ends with              | a stop, its end, its last firing, or the thread's end                                                             | the same                          | a stop, its end or its last firing                                       |
| A break is told to     | the thread, as a message that wakes it                                                                            | the same                          | `onWaitBroken`                                                           |

`setForAsker` leaves out the run's `operations`. A run that may only send mail must still hear the
reply to it.

### Running through a pause

```ts
threads.runners.use({ slots: 1, runsWhileHeld: 'user', runStep });

// In a pause of all of nixie. Left out, the threads wait.
//   true: every wake starts a step
//   'user': only a message from the user does, or a step that a crash cut or you interrupted
runsWhileHeld?: true | 'user';
```

### What a step gains

```ts
interface Step<S extends Scope> {
  // …existing, with network from outside-access.md

  // Aborts at the first forget after this place in the log, at once when one has already come.
  forgotten: (sinceSeq: number) => AbortSignal;
  act: (key: string, operation: string, input: unknown) => Promise<ActionResult | OverLimit>;
}
type OverLimit = { kind: 'over-limit'; operation: string; max: number };

// How often one run may act, by operation. An operation left out has no limit.
type NewRun = { /* …existing */ maxActions?: Readonly<Record<string, number>> };

type StepTx<S extends Scope> = {
  // …existing: take, say

  // Keeps words that the runner heard you say, such as on a call. It wakes nothing.
  hear: (heard: { text: string; copies?: readonly SubjectRef[] }) => Promise<string>;
};

type Sender = /* …existing */ { kind: 'heard'; feature: string };
```

### Reads

```ts
// On threads.messages.use, about the feature's own messages.
await kit.uses.threads.findDelivered(wired, threadID, ['draft-7', 'draft-8']);
// → { 'draft-7': 'present', 'draft-8': 'forgotten' }, and no entry for a key never delivered
await kit.uses.threads.readThreadsThatMay(wired, ['garden.dig']); // → ['conversation', '6f1c…']

// On threads.runners.use, about the feature's own threads.
await kit.uses.runner.countWaits(wired, threadID); // → 1

// On the threads service, for the distribution to hand to a feature as a port.
threadsService.readRecord(wired, threadID, query); // any thread; the shape OwnThreads.readRecord has
threadsService.wasTyped(wired, tx.action, 'https://shop.example/reset?key=…'); // → true
threadsService.readZone(wired); // timers-and-zone.md
type RecordedMessage = { /* …existing */ seq: number }; // its place in the log
```

## Two cases that prove it

**A sign-up code that the poll finds late.** A task waits for a text for 5 minutes. The phone
provider is failing, so the poll backs off and next runs after 20 minutes. It then reads a text sent
in minute 3. The wait's end has passed, but `readFoundUntilMs` still says minute 1, so the wait is
kept. The text's `fromMs` is before the end, so the task wakes. The poll moves on to minute 20, and
the wait ends.

**A reply to a narrow task, during a pause.** A task may use `mail.send` alone, from one account.
You approve its mail, and `setForAsker` sets a wait for the task's thread under the task's own
limits. You pause nixie. The reply comes in, because the mail poll runs during a pause. The wait
hears it: the task's kind may hear `mail.arrived`, and the firing's account is one the task may use.
The message waits unread, and the task steps when you resume. If the reply had come to another
account, the wait would not have heard it.

## Constraints

Hearing:

- A wait hears a firing when `atMs` is at or after the time it was set, and `fromMs` is before its
  end.
- A wait past its end stays until its source has found everything up to that end, or for 7 days. It
  hears only news from before the end, and `threads.list-waits` leaves it out.
- A match that `recent` returned never wakes the wait: its source fired it before the wait was set.
- Every firing reads the capabilities table afresh. A firing with `uses` reaches no wait whose
  `onlyUses` doesn't allow them.
- One firing wakes a thread once, whatever number of its waits match.
- A trigger that fires with no wait writes nothing.

Setting and ending:

- Threads cuts what `readRecent` returns past `limit` or before `sinceMs`.
- A forget of a mail that `recent` listed erases it from that action's result too.
- Setting the same wait again keeps its ID, its start and its last wake. `isNew` is then false.
- A wait on another thread needs both threads' columns to allow the trigger. A thread that is
  unknown or finished is refused.
- The write that finishes a thread ends each wait that wakes it. What it already delivered stays.
- A trigger that nothing offers for 1 hour marks its waits broken, and its waiters hear of it within
  a minute after that. The wait stays, and fires again when the trigger returns.
- A brought trigger follows the same hour, so a server that reconnects sooner tells nobody.
- A name in both `offers` and `brings` stops nixie from starting, or keeps the brought one out once
  it runs, with a line in the log.

Limits on a run:

- An action counts from the moment `act` first takes its key. The same key again never counts.
- An action that ends invalid, denied or failed inside `act` gives its place back. One that waits
  for you, goes out as a send or ends unknown keeps it, even when you then say no.
- A limit names only operations the run has, and is a whole number of 1 or more.
- An action at the limit writes nothing and asks nothing. The run goes on.

Words:

- Heard words read as yours to a model, marked as spoken. `wasTyped` never finds them, and neither
  does the read of your zone.
- `wasTyped` looks at your newest 50 messages in the action's last thread. The whole text must sit
  inside one typed part.
- The wake limit is told to a thread ID. The distribution passes the conversation's thread, never a
  feature's name.

## When something arrives in the middle

|                        | `threads.wait`, `setForAsker`, `waits.set`                              | a firing                                                            | a step                                                                      | the waits worker                                                            |
| ---------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| a forget               | A subject in `copies` erases the match, and the wait ends               | The message goes with its `copies`. Its wake goes too               | `forgotten` aborts, the message reads as forgotten, and the step goes on    | skips the forgotten wait                                                    |
| a pause                | An action goes on, by the rules                                         | Delivered and unread. Nothing wakes but what `runsWhileHeld` allows | One under way ends its step. After you resume, one step reads all that came | waits. Hearing compares times itself, so nothing is heard wrongly meanwhile |
| a crash or restart     | In the setter's commit, so whole or not there                           | In the source's commit, so the source finds the same news again     | Runs again. `act` returns what its keys became, and the count holds         | runs again from the table                                                   |
| a silent service       | nothing here calls out                                                  | Comes late, as in the first case                                    | The runner's own network rules, in [outside access](./outside-access.md)    | A source that stopped offering is told after the hour                       |
| the same request twice | One wait, with `isNew: false`                                           | A wait hears a key once                                             | One key, one action, one count                                              | ends a wait once                                                            |
| an older store         | A stored wait with no `onlyUses` has none, and its next set stores them | An old wait hears by the new times                                  | A run with no `maxActions` has no limits                                    | A wait already marked for a day-old absence stays marked                    |

A hold on one thread, or on a subject in its cause, stops that thread under every `runsWhileHeld`.
That is how a feature pauses one coding session.

## Contracts shared with other pieces

| Contract                                | Owner                                               | Who relies on it                                                                              |
| --------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `OfferOptions`, `Firing`, `setForAsker` | threads                                             | mail, Google, texts, MCP, time, the conversation                                              |
| `Step`, `Sender`, `hear`                | threads                                             | the agent, which marks heard words as spoken, and calls                                       |
| `runsWhileHeld: 'user'`                 | threads                                             | the agent. It treats the thread as not held by a pause of all of nixie, as it does for `true` |
| `OverLimit`                             | threads                                             | the agent passes it on, and the assistant's tools word it                                     |
| `runsWhileHeld` on a poll               | [outside access](./outside-access.md)               | threads, which keeps a pause quiet                                                            |
| `readLastForgetSeq`, `copies`           | [events and forgetting](./events-and-forgetting.md) | `forgotten` and every message                                                                 |
| `ActionOrigin`                          | [kernel actions](./kernel-actions.md)               | `mayStop`, `wasTyped`                                                                         |
| `wordMessage`                           | the distribution, from the assistant's tools        | threads and the agent                                                                         |

## What the features asked for

| Asked                                                   | Answer                                                                                         |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A reply wakes whoever sent the mail                     | Provided as `setForAsker`. The action is an argument of its own                                |
| What a new wait just missed                             | Provided as `readRecent`, returned by all three ways to set a wait                             |
| A wait that starts in the past                          | Refused. It would wake for news the caller has just been shown                                 |
| The conversation waits as a task does                   | Provided for every thread as operations of threads, in place of waits that each feature builds |
| A cap on calls in one run                               | Provided as `maxActions`                                                                       |
| Triggers that an outside server lists                   | Provided as `brings`                                                                           |
| Which threads may use an operation                      | Provided as `readThreadsThatMay`                                                               |
| Whether a message of mine arrived                       | Provided as `findDelivered`                                                                    |
| Any thread's record, for the feature that keeps moments | Provided on the service. The distribution hands it over                                        |
| Whether you typed an address                            | Provided as `wasTyped`                                                                         |
| A signal when anything is forgotten                     | Provided as `forgotten(sinceSeq)`, so a forget between two reads isn't missed                  |
| Words heard on a call                                   | Provided as `hear`                                                                             |
| A pause of one thread                                   | Built, as a hold on a subject of its cause                                                     |
| One task asking another                                 | Refused here. Tasks builds it from messages                                                    |

## Decisions

- **Each arrival is its own message.** A mail that is forgotten then takes only its own words with
  it.
- **You are told after an hour that a wait can't fire.** The built default of a day changes.
- **A task that asks another stays a task's business.** Threads holds no question and no answer.

## Designer's calls and assumptions

- **Waits are operations of threads.** Three features would otherwise each build a list, a stop and
  a way to report a break. A distribution leaves them out by giving no thread the rows.
- **A source says how far it has looked.** A fixed grace period was the other way. It fails whenever
  a poll backs off for longer than the period.
- **A pause leaves only you able to wake the conversation.** With `true`, each mail that arrived
  would start a turn during a pause.
- **The count of a run's actions lives in threads.** The kernel knows causes, not runs.
- **Heard words have a sender of their own.** An action from a session proves that you wrote a
  message, and a sound in a room proves nothing.
- **Assumes the source's clock is near ours.** Check it with each provider's first arrivals. If one
  is off, its feature widens `fromMs` and `atMs`.
- **Assumes the built hearing code takes the two times with no other change.** This rests on reading
  it, and no trial ran. Check it with the first case above, as a test.

## Accepted risks

- **A text sent just before a wait was set, and polled just after, wakes nobody.** v1 does the same.
  The window is one poll, about 20 seconds.
- **An ended wait can linger for 7 days** behind a source that never answers. It holds one row.
- **Typed words older than 50 messages don't count as typed.** The fetch is then refused with a
  reason.

## Builder decides

- The tables and their migration, and how a wait names the thread or the feature that hears.
- The wording of the refusals, starting from v1's.
- How the worker's next round is timed for an hour's absence.

## Out of scope

- Which triggers exist, and their matches: each feature's design.
- When a task finishes while a wait of its own stands: tasks, with `countWaits`.
- Times and schedules: [timers and the zone](./timers-and-zone.md).

## Open questions

None.
