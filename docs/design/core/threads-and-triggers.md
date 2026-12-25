# Threads and triggers

- Decision records: [0064](../../decisions/0064-capabilities-decide-reach.md),
  [0065](../../decisions/0065-a-cause-is-a-list-of-subject-references.md),
  [0068](../../decisions/0068-an-action-runs-once-under-its-callers-key.md)
- Read with: [thread steps](./thread-steps.md), which runs a thread that something woke

A thread is a line of work with an inbox, such as the conversation or one task. A trigger is
something a feature says can happen, such as a mail arriving, and a wait is a thread's or a
feature's request to hear of it. A thread can set a wait for itself when the distribution lets it. A
feature can also deliver news that it found late, show what a new wait just missed, and set a wait
for whoever asked.

## Shape

```mermaid
flowchart LR
  source[a feature that offers triggers] -->|fires in its commit| waits[waits]
  thread[any thread] -->|threads.wait| waits
  source -->|setWaitForAsker| waits
  feature[a feature with waits of its own] -->|set| waits
  table[capabilities table] --> waits
  waits -->|a message| inbox[a thread's inbox]
  user[you] -->|a message| inbox
  inbox --> runner[the feature's runner]
```

## Behaviours

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| v1                                                                                                                       | v2                                                                                                                                                                     | v1 test                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| The conversation or a task waits for something, such as a mail or a text                                                 | kept                                                                                                                                                                   | `it wakes the conversation with the mail that a rule matches`, `it wakes the task that a rule names, and no other`                      |
| A wait can name another live task as the one to wake, and whoever may set waits can list and end another's               | kept                                                                                                                                                                   | `#setWakeRuleInTransaction keeps rules with another target apart`                                                                       |
| The same match for the same target replaces the wait, and keeps its start and its last wake                              | kept while the wait stands. After its end, setting it again makes a new wait                                                                                           | `#setWakeRuleInTransaction replaces a live rule with the same match and target in place`                                                |
| Setting a wait shows up to 20 matches of the last 10 minutes, and wakes for none of them                                 | kept                                                                                                                                                                   | The wake-set tool's tests. Built in part: no feature gives `readRecent`, so no match shows                                              |
| A window is 15 minutes when none is given, or the time to the end when that is shorter. An end is at least 1 minute away | kept                                                                                                                                                                   | `wake-rules-config-schema.test.ts` for the default, and a new one for the shorter window                                                |
| The first match wakes at once. Later ones inside the window come together in one wake                                    | changed: each is a message of its own, readable at once, and wakes the thread when the window ends. News of one look shares a wake. The owner chose separate messages  | `#collectReadyWakes lets a rule that is not ready join the wake of a ready one`                                                         |
| Two waits of one target that match one arrival wake it once                                                              | kept                                                                                                                                                                   | `it wakes a target once when 2 of its rules match`                                                                                      |
| News counts by when the host received it, so a late poll still wakes for mail that came before the end                   | kept                                                                                                                                                                   | `it ignores mail that the host received at or after the rule expired`, `it ignores mail that the host received before the rule was set` |
| Ending a wait keeps what it already matched                                                                              | kept                                                                                                                                                                   | `#runWakeFlush still wakes for the match of a rule that was cancelled`                                                                  |
| The waits of a task that ended for good end with it                                                                      | kept                                                                                                                                                                   | `it ends the rule of a task that ended, and wakes nothing`                                                                              |
| A forgotten account ends its waits and erases what they delivered                                                        | kept                                                                                                                                                                   | `#eraseConnectionMailbox ends the rules of the connection and erases the text of its wakes`                                             |
| A source that is off keeps its waits, and they go on when it returns                                                     | kept                                                                                                                                                                   | `#runWakeFlush keeps the held texts of a source that is off, and wakes with them once it is on`                                         |
| A sent mail sets a wait for its reply, for whoever sent it, for 7 days                                                   | not built. `setWaitForAsker`, below, is ready for it                                                                                                                   | The sent-mail store's tests                                                                                                             |
| Mail and texts arrive during a pause and wake nobody until you resume                                                    | built in part: nothing brings mail or texts. Today the conversation still answers your own message in a pause, as [thread steps](./thread-steps.md#not-built-yet) says | `it delivers a mail arrival while nixie is paused`, and a new one for the step that waits                                               |

## Contracts

### A thread waits for something

```ts
// Operations of the threads service. A thread gets them by a row in the capabilities table, as it
// gets threads.read. The conversation and tasks use the same three. The assistant calls a wait a
// trigger: its tools are triggers_set, triggers_list and triggers_stop.
await act('threads.wait', {
  when: { on: 'mail.arrived', match: { from: ['orders@shop.example'] } },
  until: '2026-05-04T18:00:00+01:00',
  windowMinutes: 30,
});
// → { triggerID, isNew: true, recent: [{ atMs, text: 'Mail from orders@shop.example: …' }] }

await act('threads.list-waits', {});
// → [{ triggerID, threadID, on, match, windowMinutes, until, setAtMs, lastWakeAtMs, canFire, broken }]
await act('threads.stop-wait', { triggerID }); // → { stopped: true }

// threadID: another open thread to wake. Left out, the caller's own. You have none, so you name one.
// until is a field.time(): text for a model, milliseconds for code. A tool's input can't be a choice
// between triggers at its root, so when is a field of its own, as in tasks.create.
type WaitInput = { when: When; threadID?: string; until?: number; windowMinutes?: number };

// The distribution.
threads.create({
  // …existing
  waits: { windowMs: 15 * 60_000, recentMs: 10 * 60_000, recentCount: 20 }, // the defaults

  // Words a recent match as its message would read. Left out, the trigger type's formatWords does, and
  // a type with no words shows its value as JSON.
  wordRecent: (wired, recent, threadID) => agent.wordMessage(wired, recent, threadID),
});
```

### A feature's trigger

```ts
threads.triggers.offer<MailScope, typeof OFFERS>({
  offers: OFFERS,
  readRecent: (tx, asked) => readMatchingMail(tx, asked),
  readCopies: (tx, asked) => [accountSubject(asked.match.account)],
});

interface OfferOptions<S extends Scope, Offers extends TriggerMap> {
  // …existing: offers, checkWait, readNextAtMs, onWaitStopped

  // The first time at which nobody can wait for this any more, such as one time once it comes, or null.
  // A card that asks for the wait closes then.
  pickExpiresAtMs?(asked: AskedWait<Offers>): number | null;

  // Gets the wait with its copies. The feature puts them on what it keeps for the wait, such as a timer.
  onWaitSet?(tx: WriteTx<S>, wait: Wait & { copies: readonly SubjectRef[] }): Promise<void>;

  // What a new wait has just missed, newest first. Runs in the commit that sets the wait.
  readRecent?(tx: ReadTx<S>, asked: AskedRecent<Offers>): Promise<readonly RecentOf<Offers>[]>;

  // What the match is about, such as an account or a mail thread. A forget of any ends the wait.
  readCopies?(tx: ReadTx<S>, asked: AskedWait<Offers>): Promise<readonly SubjectRef[]>;

  // What a wait asks for, in words the user reads, such as 'every Monday at 09:00'. zone is the
  // user's. Left out, or null, the feature has no words for it.
  readMatchWords?(tx: ReadTx<S>, asked: AskedWait<Offers>, zone: string): Promise<string | null>;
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

```ts
interface Trigger {
  // …existing fields. wait: the firing isn't lost while the waiter's last run still works
  whileRunning: 'skip' | 'count' | 'wait'; // time.repeats uses wait
}
// onFired may also answer { kind: 'busy' }, for a trigger with wait. Nothing is then delivered or kept,
// and fire answers the same, so the time feature answers its timer with { kind: 'wait' }. Any other
// firing answers { kind: 'fired' }.
```

### A thread's own waits

```ts
// On threads.runners.use, about the feature's own threads. It counts the waits that can still fire.
// It leaves out a wait from setWaitForAsker that has woken the thread once, though that wait can
// wake the thread again.
await kit.uses.runner.countWaits(wired, threadID); // → 1

// Stops each wait that never ends by itself. A wait with an end stays, and so does one whose
// trigger comes once. One from setWaitForAsker stays too, and the feature that set it ends it.
await kit.uses.runner.stopEndlessWaits(tx.wired, threadID); // → 1, how many it stopped
```

### Whoever asked hears the answer

```ts
// Mail, in the apply of mail.send, which has the action. The reply may come before the send's record.
const set = await kit.uses.triggers.setWaitForAsker(tx.wired, tx.action, {
  key: `reply/${sentID}`, // the offering feature's own key
  name: 'arrived',
  match: { answers: sentID },
  windowMs: options.replyWindowMs,
  copies: [mailSubject, accountSubject],
});
// → { kind: 'set', waitID, recent } | { kind: 'refused', path, reason } | { kind: 'no-asker' }

// In the send's record, which has no action. limitWaitForAsker does nothing when no such wait
// stands, and stopWaitForAsker ends one past its end too.
await kit.uses.triggers.limitWaitForAsker(
  tx.wired,
  `reply/${sentID}`,
  tx.nowMs + options.replyWakeMs,
);
await kit.uses.triggers.stopWaitForAsker(tx.wired, `reply/${sentID}`); // it didn't go
```

The asker is the last thread in the action's cause. `no-asker` means that no thread asked, or that
the thread has ended for good. A feature that needs only the asker calls `findAskingThread`:

```ts
// Exported by the threads module. The last thread that the cause names, or null when it names none.
findAskingThread(cause: readonly SubjectRef[]): string | null;
```

### A feature's own waits

```ts
const set = await kit.uses.waits.set(tx.wired, {
  key: taskID,
  when: input.when,
  cause: tx.action.cause,
  onlyUses: tx.action.onlyUses, // kept with the wait
  copies,
});

type SetWait =
  | { kind: 'set'; waitID: string; recent: readonly Recent[] } // it delivers none of them
  | { kind: 'refused'; path: 'on' | 'match' | 'windowMs' | 'untilMs'; reason: string };
// Each Recent also carries its message type, so the agent can word it. Only threads can set the key
// that holds the type.
type Recent = { atMs: number; type: string; value: JsonValue; copies: readonly SubjectRef[] };

// What a wait asks for, in words for a card or a page. null when nothing offers the trigger, the
// match no longer fits it, or the feature has no words for it. The caller then chooses what to show.
await kit.uses.waits.describe(tx.wired, when); // → 'every Monday at 09:00 (Europe/Paris)'

// The message that tells a thread that its own wait broke. The words say that it goes on when the
// trigger returns.
'threads.wait-broken': { waitID: string; on: string; reason: WaitBreak };
```

The three ways to set a wait share one table. They differ only here:

|                        | `threads.wait`                                                                                                                                            | `setWaitForAsker`                 | `waits.set`                                                              |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------ |
| Its key belongs to     | the woken thread: a keyed digest of the trigger, the thread, the match and the limits                                                                     | the offering feature              | the waiting feature                                                      |
| Who hears              | the woken thread                                                                                                                                          | the asker                         | the thread `onFired` picks, or opens                                     |
| Checked at each firing | the woken thread's column of the capabilities table, the `operations` of the task run that was open when it was set, what the setter may hear, `onlyUses` | the asker's column and `onlyUses` | the feature's column, `operations`, what the setter may hear, `onlyUses` |
| Ends with              | a stop, its end, its last firing, or the thread's end for good                                                                                            | the same                          | a stop, its end or its last firing                                       |
| A break is told to     | the thread, as `threads.wait-broken`, which wakes it                                                                                                      | the same                          | `onWaitBroken`                                                           |

`setWaitForAsker` leaves out the task run's `operations`. A task run that may only send mail must
still hear the reply to it.

## Two cases that prove it

**A sign-up code that the poll finds late.** A task waits for a text for 5 minutes. The phone
provider is failing, so the poll backs off and next runs after 20 minutes. It then reads a text sent
in minute 3. The wait's end has passed, but the text's `fromMs` is before it, so the task wakes. A
text sent in minute 6 wakes nobody.

**A reply to a narrow task, during a pause.** A task may use `mail.send` alone, from one account.
You approve its mail, and `setWaitForAsker` sets a wait for the task's thread under the task's own
limits. You pause nixie. The reply comes in, because the mail poll runs during a pause. The wait
hears it: the task's kind may hear `mail.arrived`, and the firing's account is one the task may use.
The message waits unread, and the task steps when you resume. If the reply had come to another
account, the wait would not have heard it.

## Constraints

Hearing:

- A wait hears a firing when `atMs` is at or after the time it was set, and `fromMs` is before its
  end. The clock is not compared with the end.
- A wait past its end stays for 7 days, and hears only news from before its end. No list, count or
  question about a thread's waits includes it. Its source hears `onWaitStopped` once the 7 days are
  over, because until then the source must keep looking for late news.
- A match that `recent` returned never wakes the wait: its source fired it before the wait was set.
- Every firing reads the capabilities table afresh. A firing with `uses` reaches no wait whose
  `onlyUses` doesn't allow them.
- One firing wakes a thread once, whatever number of its waits match.
- A trigger that fires with no wait writes nothing.
- A trigger with `wait` fires for one wait at a time, so a busy waiter holds up no other.
- A thread that hears a wait of its own is never busy, whatever `whileRunning` says. The message
  waits in its inbox until its step reads it.
- A field that takes a trigger lists every trigger the thread may use, with when it fires and the
  fields of its match. nixie writes the list from the installed features. The full set has 3:
  `time.at`, `time.repeats` and `conversation.quiet`.

Setting and ending:

- No event or table holds a part of a match in the clear. The key of a `threads.wait` is
  `tx.fingerprint` of the trigger, the woken thread, the match with its keys in order, and the
  limits it hears under. Asking under other limits sets a wait of its own, and leaves the first as
  it is.
- The key that a feature gives `waits.set` or `setWaitForAsker` is kept in the clear, so the feature
  puts no part of the match in it.
- Every way to set a wait adds what `readCopies` returns to its `copies`.
- A wait from `threads.wait` copies the cause of the thread it wakes, such as its task.
- Setting a standing wait again keeps its ID, its start and its last wake, and `isNew` is false.
  When only the end or the window differs, `onWaitSet` is called only for a wait that was broken,
  because its source may have dropped what it kept.
- `waits.set` with another match for the same trigger keeps the wait's ID, and the wait hears only
  news from then on. Another trigger ends the wait and makes a new one.
- Setting a wait that has ended, or whose match was forgotten, makes a new one with a new ID.
- A window left out of `threads.wait` is the default, or the time to the end when that is shorter.
  One that you give and that is longer than the wait is refused.
- Threads cuts what `readRecent` returns past `limit` or before `sinceMs`. A forget of a mail that
  `recent` listed erases it from that action's result too.
- A wait on another thread needs both threads' columns to allow the trigger. A thread that is
  unknown or has ended for good is refused.
- The write that ends a thread for good ends each wait that wakes it. What it already delivered
  stays. A task run that ends and leaves the thread open ends none.
- `threads.wait` and `setWaitForAsker` keep the cause without its task run, so stopping that run
  leaves them standing. A later task run neither widens nor narrows them.
- Every way to set a wait leaves out of the cause the run of a thread that follows its starter, such
  as a script, so a wait that a script set stands once the script is stopped. A feature's own wait
  still goes silent when the task run that started the script is stopped.
- `threads.list-waits` lists the waits of `threads.wait` and `setWaitForAsker`, for every thread.
  Whoever may call `threads.stop-wait` may stop, skip or move any wait it lists. One that a feature
  set with `waits.set` is unknown to both, and that feature lists and stops it.
- A wait that ends while its source is left out of nixie hears nothing more, and no list, count or
  question includes it. Once the source is back, it hears `onWaitStopped` within a minute.
- A wait set by `setWaitForAsker` has no end until `limitWaitForAsker` gives it one.
  `stopWaitForAsker` also ends a wait that is past its end.
- A trigger that nothing offers for 1 hour marks its waits broken, and whoever hears them is told
  once, within a minute after that. The wait stays, and fires again when the trigger returns.

## When something arrives in the middle

|                        | setting a wait                                                                                              | a firing                                                                 | the waits worker                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| a forget               | A subject in `copies` erases the match at once, and the wait hears nothing more. No read counts or lists it | The message goes with its `copies`. Its wake goes too                    | Ends the forgotten wait within a minute, also in a pause, and tells the trigger's feature, so its timers stop |
| a pause                | An action goes on, by the rules                                                                             | Delivered and unread. What wakes is in [thread steps](./thread-steps.md) | Goes on. It starts no work                                                                                    |
| a crash or restart     | In the setter's commit, so whole or not there                                                               | In the source's commit, so the source finds the same news again          | Runs again from the table                                                                                     |
| a silent service       | nothing here calls out                                                                                      | Comes late, as in the first case                                         | A trigger that nothing offers is told after the hour                                                          |
| the same request twice | One wait, with `isNew: false`                                                                               | A wait hears a key once                                                  | Ends a wait once                                                                                              |

## Contracts shared with other pieces

| Contract                                                                             | Owner                                               | Who relies on it                                 |
| ------------------------------------------------------------------------------------ | --------------------------------------------------- | ------------------------------------------------ |
| `OfferOptions`, `Firing`, `setWaitForAsker`, `limitWaitForAsker`, `stopWaitForAsker` | threads                                             | time and the conversation offer triggers         |
| `threads.wait-broken`                                                                | threads                                             | the assistant's tools, which word it             |
| `copies`, a forget that ends a wait within a minute                                  | [events and forgetting](./events-and-forgetting.md) | every wait                                       |
| `ActionOrigin`                                                                       | [kernel actions](../../architecture/actions.md)     | `mayStop`                                        |
| `wordMessage`, for `wordRecent`                                                      | [the agent](./agent.md)                             | threads, wired by the distribution as a function |

## Decisions

- **Each arrival is its own message.** A mail that is forgotten then takes only its own words with
  it.
- **You are told after an hour that a wait can't fire.**
- **A task that asks another stays a task's business.** Threads holds no question and no answer.

## Designer's calls and assumptions

- **Waits are operations of threads.** Three features would otherwise each build a list, a stop and
  a way to report a break. A distribution leaves them out by giving no thread the rows.
- **Every ended wait stays for 7 days.** Asking each source how far it has looked was the other way.
  Every source would have to answer, and a wrong answer would lose news.
- **Assumes the source's clock is near ours.** Check it with each provider's first arrivals. If one
  is off, its feature widens `fromMs` and `atMs`.

## Accepted risks

- **A text sent just before a wait was set, and polled just after, wakes nobody.** The window is one
  poll, and longer while a source fails. `recent` can't show it, because nixie hasn't read it yet.
- **An ended wait costs a row for 7 days.**
- **A wait that a task set for another thread stays when you pause or stop the task.** You see that
  thread wake, and `threads.stop-wait` ends the wait.
- **A wait set on an idle ongoing task hears by the task's column, and not by the fewer actions its
  next task run gets.** Whoever set it may hear the same news, and could pass it on in a message.
- **An approval card for a wait shows its match after a forget of what the match is about,** until
  you answer the card. `checkWait` then refuses the wait, because what the match names is gone.
- **A thread that may no longer hear a trigger is still told that its one firing came.** It learns
  that the time passed, and nothing of the message.

## Builder decides

- The tables and their migration, and how a wait names the thread or the feature that hears.
- The wording of the refusals, starting from v1's.
- How the worker's next round is timed for an hour's absence.

## Not built yet

- No feature offers `mail.arrived`, `texts.arrived`, `google.mail-arrived` or `screens.changed`.
- No feature calls `setWaitForAsker` or gives a trigger `readRecent`, so no sent mail waits 7 days
  for its reply, and the two sketches that name mail are examples.
- No test shows that a task on a repeat keeps its waits after its first task run ends.

## Out of scope

- What the match of each trigger holds: each feature's design.
- When a task ends while a wait of its own stands: tasks, with `countWaits`.
- Times and schedules: [times and the user's zone](../../architecture/times.md).
- A wait that starts in the past. It would wake for news the caller has just been shown.
- One task asking another. Tasks builds it from messages.
