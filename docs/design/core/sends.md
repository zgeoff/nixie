# Sends

- **Decision records:** [0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)
- **Read with:** [outside access](outside-access.md), which owns where a send may go

A send is how an action changes or reads something outside nixie. The kernel commits what to send
with the action, attempts it after the commit, and never repeats one that may have gone. Today eight
silent services stop every other send. A read that gets no answer ends in a question to you. A
server that says "still working" looks like one that never answered. A mail approved on Friday can
leave on Monday. This design settles those, so a send ends in good time and says what is known.

A send that may have gone goes again only on proof that it never arrived, or when a repeat can do no
harm. Unless it is found done, its outcome says that it may have gone.

## Shape

```mermaid
flowchart LR
  queued -->|"room in its lane, rules allow"| attempting
  attempting -->|answer| done
  attempting -->|"refusal, tries left"| queued
  attempting -->|StillWorkingError| working
  attempting -->|"no answer in timeLimitMs"| unknown
  working -->|probe at lookAtMs| done
  unknown -->|"probe: landed"| done
  unknown -->|"probe: missing, tries left"| queued
  unknown -->|"whenUnknown: fail"| failed
  unknown -->|"whenUnknown: ask"| question[a question to you]
```

## Behaviours

| What v1 does                                                                      | v2          | v1 test to carry across, or the reason for a change                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keeps the key after an unknown outcome, and changes it after a refusal            | changed     | v2 has one key for all today. `it calls the provider with the action ID as the idempotency key`, `it calls the provider with the action ID and the count of refused attempts as the key after a refusal`, `it retries an unknown outcome under the same key while the provider keeps the key`. Unlike v1, the key also stays while an earlier attempt under it may have gone |
| Lets a refused send that waits for its next try go on after a stop                | changed     | A stop ends it, because you stopped the work                                                                                                                                                                                                                                                                                                                                 |
| Settles an unknown outcome as done when a check finds it, and sends nothing again | kept, built | `it settles an unknown outcome as done when the check finds the send, and sends nothing again`                                                                                                                                                                                                                                                                               |
| Waits before it trusts a check that finds nothing                                 | changed     | `it runs the check once the declared trust time has passed since the attempt started`. The time counts from the end of the attempt, because an attempt can now last as long as the wait                                                                                                                                                                                      |
| Brings the 3rd unknown outcome in a row to you, whatever the connector declares   | changed     | The probe always goes first, and `whenUnknown` says whether you are asked                                                                                                                                                                                                                                                                                                    |
| Lets a connector say that a check which finds nothing proves nothing              | kept        | `it brings an unknown outcome to the owner when the check finds nothing and the connector asks`. The probe answers `unknown`                                                                                                                                                                                                                                                 |
| Ends a read that gets no answer as failed, and asks nobody                        | kept        | None for the queue, because v1's reads never entered it. The builder writes one                                                                                                                                                                                                                                                                                              |
| Tries a refusal that can clear 5 times on a schedule                              | kept, built | `it fails a refusal that can clear on its fifth attempt`                                                                                                                                                                                                                                                                                                                     |
| Tries a notification 3 times, and a ring once                                     | kept        | `tries`, below                                                                                                                                                                                                                                                                                                                                                               |
| Runs 4 actions at once                                                            | changed     | `it runs 4 actions at once by default` becomes 4 for each service a feature contacts                                                                                                                                                                                                                                                                                         |
| Does one thing at a time on the desktop                                           | kept        | A lane named by the desktop's subject                                                                                                                                                                                                                                                                                                                                        |
| Fails an action past its deadline, before and after the rules check               | kept        | `it fails an action past its deadline before it records an attempt or calls the provider`, and `it fails an action whose deadline passes while its policy check runs, and calls no provider`                                                                                                                                                                                 |
| Starts nothing new while nixie is paused, and lets an attempt under way finish    | kept, built | `it starts no attempt and calls nothing when a hold begins between the last check and the commit`                                                                                                                                                                                                                                                                            |
| Notifies you while nixie is paused                                                | kept        | `runsWhileHeld`, below                                                                                                                                                                                                                                                                                                                                                       |
| Lets one text settle one send only                                                | kept        | `foundID`, below                                                                                                                                                                                                                                                                                                                                                             |
| Records a payment that may have gone as unconfirmed, and asks nobody              | kept        | `whenUnknown: 'fail'`, below                                                                                                                                                                                                                                                                                                                                                 |
| Ends a request to a tool server at 60 seconds                                     | changed     | The limit stays the default. A server that says it is still working is asked again later                                                                                                                                                                                                                                                                                     |
| Lets you say that an unknown send did not happen, and shows when each attempt ran | changed     | The card offers "Send it again", "It happened" and "Drop it", and counts the tries. "It did not happen" goes, because no action with a charge raises this card                                                                                                                                                                                                               |

## Contracts

### What a send declares

```ts
// The kernel module. Each new field may be left out.
interface Send<S extends Scope, Intent, Sent, Output, Refusal> {
  // …existing fields: intent, attempt, probe, retry, waitMs, record
  timeLimitMs?: number; // 60_000. To the reply's first byte, and again between bytes. No socket
  settlesWithinMs?: number; // 60_000. From the end of an attempt to its probe
  whenUnknown?: 'ask' | 'fail'; // where the kernel would ask you whether the send happened
  lane?: (intent: Intent) => Lane; // left out, one lane for each service, 4 at once
  tries?: (intent: Intent) => number; // 5. Attempts in all, after a refusal or an unknown outcome
  startBeforeMs?: (intent: Intent, times: SendTimes) => number | null; // no attempt starts after it
  foundID?: (sent: Sent) => string; // the service's own ID of what went, which settles one send only
  // Goes out during a pause: what tells you something on your own devices, a sign-in that you are
  // doing, and the end of outside work that you stopped.
  runsWhileHeld?: true;
}

interface Lane {
  name: string | SubjectRef; // a string is this feature's own; a subject is shared by all that use it
  atOnce: number;
}

interface SendTimes {
  // …existing fields: queuedAtMs, startedAtMs
  approvedAtMs: number | null; // when you pressed approve, last. Null when nobody was asked
}

// The distribution's plan. Required, because the kernel holds no cautious default.
interface HostPlan {
  // …existing fields
  whenUnknown: { read: 'ask' | 'fail'; change: 'ask' | 'fail' }; // by the impact's changesData
}
```

The standard distribution ships `{ read: 'fail', change: 'ask' }`. A read that got no answer fails
and says so, and whoever asked can read again.

### What an attempt and a probe can say

```ts
// In an attempt. The server has the work and answers later.
throw new StillWorkingError({ lookAtMs: reply.pollAtMs });

// The server wants you, and may already have changed something. Without the option nothing has.
// With the option, the next attempt goes on with the same work and never starts it anew.
throw new NeedsUserError('garden asks: how deep?', { fields, mayHaveChanged: true });

// The server failed in words of its own, and may have changed something first.
throw new SendRefusedError('garden: the hose came off', { mayHaveChanged: true });

type ProbeResult<Sent> =
  | { kind: 'landed'; sent: Sent | null }
  | { kind: 'missing' } // proven: no attempt so far arrived
  | { kind: 'working'; lookAtMs: number }
  | { kind: 'unknown' };

interface ProbeContext<S extends Scope> {
  // …existing fields, and the network of outside-access.md
  isRestored: boolean; // the store came back from a copy, so nixie's own notes may be too old
}

type Outcome<Sent> =
  // …existing kinds. 'abandoned' has mayHaveGone today
  { kind: 'failed'; reason: string; tooLate?: true; mayHaveGone?: true };

// A member of ActionResult. heldBy is worked out for each reply, and never stored.
type Sending = { kind: 'sending'; /* …existing fields */ heldBy?: readonly Hold[] };
```

### What the log keeps

```ts
// The kernel's events. A new state 'working' joins kernel_sends.
'kernel.send-queued': { /* …existing fields */ whenUnknown: 'ask' | 'fail'; broughtBy?: string };
'kernel.send-answered': { /* …existing fields */ givenAtMs?: number };
'kernel.send-held': { /* …existing fields */ mayHaveChanged?: true };
'kernel.send-working': { attempt: number; lookAtMs: number };
'kernel.send-probed': { found: 'landed' | 'missing' | 'working' | 'unknown' };
// mayHaveGone, an existing field, is kept for 'failed' too
'kernel.send-outcome': { /* …existing fields */ tooLate?: true; foundDigest?: string };
```

```ts
// The reason on a question about a send whose outcome is unknown. Its card shows each part.
{
  kind: 'unknown-send', sendID: string, attempts: number,
  why: UnknownReason, // the kernel's type, which kernel.send-unknown already stores
  probes: readonly { found: 'landed' | 'missing' | 'working' | 'unknown'; atMs: number }[], // oldest first
}
```

Every queued send holds its `whenUnknown`. No event holds a lane, because its name can come from the
sealed intent.

## Four sends against the contract

**Mail.** An approved mail is worth sending for a day. A mailbox that doesn't show it yet proves
nothing.

```ts
send: {
  intent: sendIntent,
  retry: { kind: 'never' },
  startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
  attempt: (intent, context) => host.send(context, toMail(intent)),
  probe: findSentMail, // unknown when the mailbox doesn't show it
  foundID: (sent) => sent.hostID,
  record: writeOutcome,
}
```

**A tool of an outside server.** The attempt lasts seconds, and the work an hour.

```ts
send: {
  intent, // holds the form of the tool that you approved; the attempt refuses when it has changed
  retry: { kind: server.isHintTrusted && tool.isReadOnly ? 'repeatable' : 'never' },
  attempt: async (intent, context) => {
    const reply = await client.callTool(context.network, intent);
    if (reply.kind !== 'working') return reply.result;

    await context.write((tx) => mcp.writeTask(tx.wired, context.key, reply.taskID));
    throw new StillWorkingError({ lookAtMs: reply.pollAtMs });
  },
  probe: async (_intent, context) => {
    const taskID = await context.read((tx) => mcp.readTask(tx.wired, context.key));
    return taskID === null ? { kind: 'unknown' } : client.readTask(context.network, taskID);
  },
  record,
}
```

**A payment.** The wallet notes that it may have paid before it presses the button. Only a note that
is surely complete proves that nothing was paid.

```ts
send: {
  intent: payIntent,
  retry: { kind: 'never' },
  whenUnknown: 'fail', // record hears failed with mayHaveGone, and writes an unconfirmed purchase
  timeLimitMs: 6 * 60_000, // your bank's own check takes up to 5 minutes
  lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with whatever clicks there
  attempt: payOnce,
  probe: readMayHavePaid, // missing only when its own note is complete, so never after a restore
  settlesWithinMs: 0, // its own note needs no time to show
  record: writePurchase,
}
```

## Constraints

### Starting

- Before each attempt the kernel checks, in one transaction: holds, a stop of the work, the rules,
  the places the approval covered, then `startBeforeMs` against a clock read at that moment. It then
  marks the attempt started.
- `approvedAtMs` is when you pressed approve, also when a pause kept the answer until later.
- When `startBeforeMs` passes, during a pause too, a send whose next step is an attempt ends as
  `failed` with `tooLate`. A question that would lead to that attempt closes with it.
- `startBeforeMs` leaves a probe alone. When the probe then answers `missing`, the send ends as too
  late.
- While the feature of a send isn't installed, or the feature that brought it isn't, the send waits
  at whatever step it is. Once it is back, `startBeforeMs` is judged first. An operation that an
  installed feature no longer has ends the send, as failed when nothing may have gone.
- When it has passed, a question about whether a send happened stays open, without "Send it again".
- Waits between attempts are 30 seconds, then 2, 8 and 30 minutes, and 30 minutes from then on. An
  attempt that asked you isn't counted. "Send it again" gives one attempt, whatever `tries` says.

### Lanes

- An attempt or a probe takes one place in its lane, from its start to its end.
- The lane of a send that names none is its feature and the first contact in its impact, 4 at once.
  A send that contacts nothing uses its feature's own lane.
- When the sends in one lane give different numbers, the smallest `atOnce` holds.
- The send that fell due first goes first within a lane. No limit covers all lanes together.
- When `lane` throws, or the intent can't be opened, the send uses the lane of one that names none.
- When `startBeforeMs` or `tries` throws, that send waits and is tried again like one whose rules
  can't be read, and shows in nixie's health. No other send waits for it.

### Ending an attempt

- The time limit counts from the start of the attempt, and starts again as each request's connection
  opens, at the first byte of its reply and at each byte after that. A byte counts as it reaches the
  network, also when the scrub still holds it back. A long reply can go on while its bytes keep
  coming, but the bytes of a packed reply stop counting past its `maxBytes`. A request that is
  refused doesn't start the limit again, and neither do a socket's messages.
- At `timeLimitMs` the kernel aborts the attempt's signal and ends its network. Five seconds later
  it records the attempt as unknown and frees the lane, whether or not the code has returned. When
  nixie itself stops, it starts nothing and gives an attempt 30 seconds. The next start finds what
  was cut.
- From the abort on, everything that took the attempt's `context` refuses: `read`, `write`,
  `network`, a sandbox or a desktop opened with it, and a page fill. A `write` checks again just
  before its transaction commits. A commit already on its way to the store stands. It lands before
  the attempt is recorded, so a probe sees it. A late answer is dropped.
- Inside one attempt, code repeats a request only when nothing left, when the send is repeatable, or
  when the request carries the key and the service still holds it.
- An attempt that ends in a refusal sent nothing, unless the refusal says `mayHaveChanged`. That one
  ends the send as `failed` with its words and `mayHaveGone`. nixie doesn't probe it, ask you or try
  it again. A refusal by the network counts as unknown when an earlier request of the same attempt
  had left.

### When nobody knows whether it went

- When an attempt or a probe throws and nobody can tell what became of the send, as when its code
  breaks or its connection drops, or when an answer can't be recorded, nixie logs one
  `kernel.worker_failed` line with the action, the operation and the error's class. It logs none
  when an attempt or a probe is cut off, including at its time limit, so you can tell a bug from a
  silent service.
- A send with a probe is always probed first, `settlesWithinMs` after the attempt ended.
- The key is the action's ID, the send's place, and the number of plain refusals when there are any,
  because a service may replay a refusal under the old key. A refusal leaves the key alone while an
  earlier attempt under it may have gone. An unknown outcome and a `missing` never change it. A
  probe gets the key of the attempt it asks about.
- `missing` speaks for every attempt so far. The send goes again under any `retry`, after the wait
  of a refusal. When no try is left it ends as `failed`, asks nobody, and doesn't say that it may
  have gone.
- After a probe's `unknown`, a `repeatable` send goes again. With no probe, so does one whose key
  the service still holds, unless the store was restored since: the copy may hold an older key. Both
  stop when the tries run out, or at the third attempt in a row that got no answer.
- In every other case `whenUnknown` applies, also when the operation has gone or a refusal ended a
  send whose earlier attempt may have gone. `fail` ends it as `failed` with `mayHaveGone`. `ask`
  asks you.
- Every ending but `done` carries `mayHaveGone` when an attempt was neither refused nor proven
  missing, or was refused with `mayHaveChanged`. A forget, a restart and activity all keep the mark.
- The kernel works `whenUnknown` out when it queues the send, and never again.
- An attempt that asked you with `mayHaveChanged` counts as one that may have gone. Your answer to
  it never approves the action.
- After that answer, the probe still goes first. Unless it finds the send `landed` or `working`, one
  attempt goes at once with your answer, under any `retry`, and also with no probe or no try left.
  The attempt goes on with the same work, so nothing goes twice. When it is refused, or asks before
  it changes anything, the next one may go too. After a restore your answer no longer allows this
  attempt, because the attempt may have gone since the copy.

### Probes

- A probe changes nothing outside, and answers `missing` only with proof. It answers `unknown` while
  another open send could match what it found.
- The kernel keeps a keyed digest of each `foundID` for the feature, from attempts and probes. In
  the write that records a probe's `landed`, an ID that another send holds makes the answer
  `unknown`.
- `isRestored` is true for every send that had not ended when the copy was taken, until it ends. A
  probe answers `unknown` then when it reads nixie's own notes, or looks for the key alone. A
  refusal after the copy may have given a later attempt a key that the copy doesn't hold.

### Still working

- `StillWorkingError` needs a probe. From a send without one, it counts as an unknown outcome.
- The kernel probes at `lookAtMs`, and never sooner than 1 second from now.
- Once an attempt or a probe has said that the work goes on, a probe that throws or answers
  `unknown` is asked again after 30 seconds, then 2, 8 and 30 minutes. The fifth in a row follows
  `whenUnknown`. A `working` answer sets the count back. The send never goes again on such an
  `unknown`.

### Held sends

- A send with `runsWhileHeld` goes out during a pause of all nixie. It still waits for a hold on
  what it uses, and for the hold of a restored store.
- A pause of one task holds each of its sends that nixie hasn't attempted. A send that nixie has
  attempted goes on to its outcome. When a restored copy holds a send that nixie never attempted,
  its probe and its question don't wait for the task. Its first attempt waits, unless you choose
  "Send it again".
- A task that finishes leaves its sends going, also those that wait for your yes. Each later outcome
  goes to the thread that started the task. Only a stop withdraws sends that haven't started.
- A caller that waits for a held send is answered at once with `heldBy`, also when the pause starts
  during the wait.

### What arrives in the middle

A stop, a forget, a deny and an expiry never cut off an attempt, because that would leave a send
that may have gone. They end what comes after it.

| Arrives                                                    | Next step is an attempt: queued, or a question before it                | An attempt is out                                                                                                     | Next step is a probe                                 | "Did it happen?" is open                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| a forget of the action                                     | abandoned                                                               | runs to its end or its limit. An answer or a refusal is recorded without its words. With neither it ends as abandoned | abandoned, may have gone. Nothing looks              | abandoned, may have gone. The question closes           |
| a stop of the work                                         | abandoned                                                               | runs to its end or its limit. No attempt follows                                                                      | the probe goes on. `missing` ends it as abandoned    | stays open                                              |
| a deny, or an approval that expires                        | abandoned                                                               | a deny stops the next attempt                                                                                         | the probe obeys a deny of its place                  | stays open                                              |
| a pause                                                    | waits, and `startBeforeMs` still counts                                 | runs to its end or its limit                                                                                          | waits until you resume                               | stays open. An answer waits for the resume              |
| a restore                                                  | counts as one that may have gone. Once you resume, its probe goes first | the same                                                                                                              | probed once you resume                               | the question closes, and is asked again once you resume |
| a crash or restart, or a stop of nixie past its 30 seconds | goes on, its lane worked out again                                      | unknown at the next start, then the probe                                                                             | goes on at its time, or at once when that has passed | stays open                                              |
| a silent service                                           | nothing to see                                                          | ends at `timeLimitMs`, as unknown                                                                                     | the probe ends at its limit, as unknown              | nothing to see                                          |
| the same request twice                                     | the action's key makes it one send                                      | the same send, and the same key to the service                                                                        | the same                                             | the first answer counts                                 |

- "Abandoned" says `mayHaveGone` whenever an earlier attempt may have gone.
- A send that is still working is probed as in the third column, except that a stop ends it as
  abandoned. Its feature then hears, and can have its worker tell the server to cancel.
- `record` and whoever asked hear every ending, however late. `record` gets the intent. A forget
  leaves the intent, and what `record` appends, as [events and forgetting](events-and-forgetting.md)
  says.
- When you choose "Send it again" after a stop, one attempt goes, and the rules judge each new place
  that the attempt finds. A stop after "Send it again" still wins.
- Neither a year's expiry nor nixie putting its own upgrade copy back changes a send.
- At the first start after a restore, a send whose action lost its words ends as abandoned, may have
  gone, before any send is probed or asked about.

## Contracts shared with other pieces

| Contract                                                   | Owner                                                          | Who uses it                                                      |
| ---------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------------- |
| `Send`, `ProbeResult`, `StillWorkingError`                 | the kernel's sends                                             | every feature that goes outside                                  |
| `context.network`, `checkDestination`, `PlaceRefusedError` | [outside access](outside-access.md)                            | every attempt and probe                                          |
| `HostPlan.whenUnknown`                                     | the kernel. The distribution sets it                           | record 0019 names the setting                                    |
| `heldBy` on `sending`                                      | the kernel's sends                                             | the assistant's tools word it, and the conversation shows it     |
| `mayHaveGone` and `tooLate`                                | the kernel's sends, in the outcome and in `ActionRecord.sends` | the assistant's tools and the web client word them               |
| A price, and a charge when no answer comes                 | spending                                                       | `record` hears every ending, so a `mayHaveGone` keeps the charge |

## Designer's calls and assumptions

- **The wait before a probe counts from the attempt's end.** Turned down: counting from its start.
  An attempt that runs as long as the wait would be probed before the service shows it, and nixie
  would send twice.
- **Five proven misses fail.** Nothing went out, so a question would only delay the news.
- **An attempt that asks you may say that it changed something.** A tool server can ask midway, and
  the send then counts as one that may have gone.
- **Four at once for each service.** Turned down: four for each feature, where one silent mailbox
  stops the feature's others, and one larger pool, which more silent services fill.

## Accepted risks

- **A feature that names a lane for every site can run many at once.** You would see a busy machine.
- **A server that says "working" for ever keeps its send open.** You see it, and a stop ends it.
- **A restore brings back work you stopped since the copy.** It waits until you resume.

## Builder decides

- How digests are stored and dropped, how the worker finds the next send, wording, and names.

## Build order

Build this before [outside access](outside-access.md). It needs no network.

1. Correct what exists: the approval's time, the wait before a probe, the probe first, `missing`,
   `mayHaveGone` on every ending, a forget, a stop, a restore, and a `lane` that throws.
2. Add `whenUnknown`, `tries`, `startBeforeMs` and `mayHaveChanged`, with a new version of the sends
   projection, the contract snapshot and activity.
3. Add the time limit and the lanes, then everything that refuses once an attempt has ended. Until
   outside access adds `contacts`, a send that names no lane uses its feature's own. That change
   also moves the default to the first contact, with a test that four silent sends to one service
   stop no send of the same feature to another.
4. Add still working, `foundID`, `heldBy` and `runsWhileHeld`.

## Done when

Each line is a test on a real store and the manual clock.

- Nine sends to a silent service stop no send to another service, and each ends at its limit.
- An approval resumed after `startBeforeMs` sends nothing and says too late. So does a deadline that
  passes while the rules are read.
- A probe starts `settlesWithinMs` after the attempt ended, and not before.
- Five attempts, each proven missing, end as `failed` with no question and no `mayHaveGone`.
- Every cell of the table above ends as written, and each state survives a restart and a restore.
- In a restored copy, a send that nixie never attempted waits while its task is paused, also once a
  probe proves it missing.
- A restored payment is never attempted, whichever state the copy held it in.
- A payment with no answer ends as `failed` with `mayHaveGone`, and asks nothing.
- After a plain refusal the next attempt has a new key. After a lost attempt, and a refusal that
  follows it, it has the same one. A restored send with only a key stays unsent.
- A refusal after a lost attempt never reads as "not sent".
- A sandbox opened by an attempt that hit its limit refuses its next call, and so does a write that
  was waiting for the store.
- Two alike texts, one of which arrived, end as one done and one unknown.
- The card of an unknown outcome gives why nixie can't tell, and each check with its time.
- A refusal with `mayHaveChanged` ends the send at once, with its words and `mayHaveGone`.
- After the probe, your answer to a question asked with `mayHaveChanged` lets one attempt go, under
  each kind of `retry`.
- A send queued before its feature was left out goes, or ends as too late, once the feature is back.
- A store from before this change opens, and its sends end as the older-store row says.
