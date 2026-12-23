# Sends

- **Decision records:** [0019](../../decisions/0019-never-retry-a-possibly-sent-action-blindly.md),
  [0067](../../decisions/0067-the-kernel-owns-sends.md),
  [0079](../../decisions/0079-a-restored-store-starts-held.md)
- **Read with:** [outside access](outside-access.md), which owns where a send may go

A send is how an action changes or reads something outside nixie. The kernel commits what to send
with the action, attempts it after the commit, and never repeats one that may have gone. Four things
go wrong today. Eight silent services stop every other send. A read that gets no answer ends in a
question to you. A server that says "still working" looks like one that never answered. A mail
approved on Friday can leave on Monday. This design settles those, so a send ends in good time and
says what is known.

## Shape

```mermaid
flowchart LR
  queued -->|"room in its lane, rules allow"| attempting
  queued -->|past startBeforeMs| failed
  attempting -->|answer| done
  attempting -->|refusal| failed
  attempting -->|StillWorkingError| working
  working -->|probe at lookAtMs| done
  attempting -->|no answer in timeLimitMs| unknown
  unknown -->|probe| done
  unknown -->|whenUnknown: fail| failed
  unknown -->|whenUnknown: ask| question[a question to you]
```

## Behaviours

| What v1 does                                                                      | v2          | v1 test to carry across, or the reason for a change                                                                                                                                          |
| --------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gives every attempt of one action the same key                                    | kept, built | `it calls the provider with the action ID as the idempotency key`                                                                                                                            |
| Settles an unknown outcome as done when a check finds it, and sends nothing again | kept, built | `it settles an unknown outcome as done when the check finds the send, and sends nothing again`                                                                                               |
| Waits before it trusts a check that finds nothing                                 | kept, built | `it runs the check once the declared trust time has passed since the attempt started`                                                                                                        |
| Brings the 3rd unknown outcome in a row to you, whatever the connector declares   | changed     | The send's `whenUnknown`, or the distribution's setting, says whether you are asked                                                                                                          |
| Lets a connector say that a check which finds nothing proves nothing              | kept        | `it brings an unknown outcome to the owner when the check finds nothing and the connector asks`. The probe answers `unknown`                                                                 |
| Ends a read that gets no answer as failed, and asks nobody                        | kept        | None is written for the queue, because v1's reads never entered it. The builder writes one                                                                                                   |
| Tries a refusal that can clear 5 times on a schedule                              | kept, built | `it fails a refusal that can clear on its fifth attempt`                                                                                                                                     |
| Tries a notification 3 times, and a ring once                                     | kept        | `tries`, below                                                                                                                                                                               |
| Runs 4 actions at once                                                            | changed     | `it runs 4 actions at once by default` becomes 4 for each feature, so one silent service can't stop the others                                                                               |
| Does one thing at a time on the desktop                                           | kept        | A lane named by the desktop's subject                                                                                                                                                        |
| Fails an action past its deadline, before and after the rules check               | kept        | `it fails an action past its deadline before it records an attempt or calls the provider`, and `it fails an action whose deadline passes while its policy check runs, and calls no provider` |
| Starts nothing new while nixie is paused, and lets an attempt under way finish    | kept, built | `it starts no attempt and calls nothing when a hold begins between the last check and the commit`                                                                                            |
| Notifies you while nixie is paused                                                | kept        | `runsWhileHeld`, below                                                                                                                                                                       |
| Lets one text settle one send only                                                | kept        | `foundID`, below                                                                                                                                                                             |
| Records a payment that may have gone as unconfirmed, and asks nobody              | kept        | The wallet's probe, below                                                                                                                                                                    |
| Cuts a call to a tool server at 60 seconds                                        | changed     | The limit stays the default. A server that says it is still working is asked again later                                                                                                     |

## Contracts

### What a send declares

```ts
// The kernel module. Each new field may be left out.
interface Send<S extends Scope, Intent, Sent, Output, Refusal> {
  // …existing fields: intent, attempt, probe, retry, settlesWithinMs, waitMs, record

  timeLimitMs?: number; // 60_000. How long one attempt, or one probe, may take
  whenUnknown?: 'ask' | 'fail'; // what to do where the kernel can neither repeat it nor find it out
  lane?: (intent: Intent) => Lane; // left out, the feature's own lane, 4 at once
  tries?: (intent: Intent) => number; // 5. Refusals that can clear, before the send fails
  startBeforeMs?: (intent: Intent, times: SendTimes) => number | null; // no attempt starts after it
  runsWhileHeld?: true; // goes out during a pause, for what tells you something on your own devices
}

interface Lane {
  name: string | SubjectRef; // a string is this feature's own; a subject is shared by all that use it
  atOnce: number;
}

interface SendTimes {
  // …existing fields: queuedAtMs, startedAtMs
  approvedAtMs: number | null; // the latest approval, or null when nobody was asked
}

// The distribution's plan. Required, because the kernel holds no cautious default.
interface HostPlan {
  // …existing fields
  whenUnknown: { read: 'ask' | 'fail'; change: 'ask' | 'fail' }; // by the impact's changesData
}
```

The standard distribution sets `{ read: 'fail', change: 'ask' }`.

### What an attempt and a probe can say

```ts
// In an attempt. The server has the work and answers later.
throw new StillWorkingError({ lookAtMs: reply.pollAtMs });

// The server wants you, and may already have changed something. Rejecting then ends the send as one
// that may have gone. Without the option, nothing has changed yet, as today.
throw new NeedsUserError('garden asks: how deep?', { fields, mayHaveChanged: true });
```

```ts
type ProbeResult<Sent> =
  | { kind: 'landed'; sent: Sent | null; foundID?: string } // the service's own ID of what was found
  | { kind: 'missing' } // proven: it never arrived, so the kernel sends it again, under 'never' too
  | { kind: 'working'; lookAtMs: number }
  | { kind: 'unknown' };

interface ProbeContext<S extends Scope> {
  // …existing fields, and the network of the attempt
  isRestored: boolean; // the store came back from a copy, so nixie's own notes may be too old
}

type Outcome<Sent> =
  // …existing kinds
  { kind: 'failed'; reason: string; mayHaveGone?: true };

// What a caller that waits hears at once, in place of waiting for a send that a pause holds.
type Sending = { kind: 'sending'; /* …existing fields */ heldBy?: readonly Hold[] };
```

### What the log keeps

```ts
// The kernel's events. A new state 'working' joins kernel_sends.
'kernel.send-working': { attempt: number; lookAtMs: number };
'kernel.send-probed': { found: 'landed' | 'missing' | 'working' | 'unknown'; foundDigest?: string };
'kernel.send-outcome': { /* …existing fields */ tooLate?: true };
```

An older store holds none of these, and each new key is optional to its reader. A lane is never
stored: its name can come from the sealed intent, so the kernel works it out again after a restart.

## Four sends against the contract

**Mail.** An approved mail is worth sending for a day. A mailbox that doesn't show it yet proves
nothing.

```ts
send: {
  intent: sendIntent,
  retry: { kind: 'never' },
  startBeforeMs: (_intent, times) => (times.approvedAtMs ?? times.queuedAtMs) + options.sendWithinMs,
  attempt: (intent, context) => host.send(context, toMail(intent)),
  probe: async (intent, context) => {
    const found = await host.findSent(context, intent.messageID);

    return found === null
      ? { kind: 'unknown' }
      : { kind: 'landed', sent: found, foundID: found.hostID };
  },
  record: writeOutcome,
}
```

**A tool of an outside server.** The attempt lasts seconds, and the work an hour.

```ts
send: {
  intent, // holds the form of the tool that you approved; the attempt refuses when it has changed
  retry: { kind: isReadOnly ? 'repeatable' : 'never' },
  lane: () => ({ name: { type: 'mcp.server', id: serverID }, atOnce: 4 }),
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

**A payment.** The wallet notes that it may have paid before it presses the button. The probe reads
the note, so nobody is asked, and nothing is paid twice.

```ts
send: {
  intent: payIntent,
  retry: { kind: 'never' },
  timeLimitMs: 6 * 60_000, // your bank's own check takes up to 5 minutes
  lane: (intent) => ({ name: intent.desktop, atOnce: 1 }), // shared with whatever clicks there
  attempt: payOnce,
  probe: async (intent, context) => {
    const mayHavePaid = await context.read((tx) => readMayHavePaid(tx, intent));

    return mayHavePaid || context.isRestored
      ? { kind: 'landed', sent: { status: 'unconfirmed' } }
      : { kind: 'missing' };
  },
  settlesWithinMs: 0,
  record: writePurchase,
}
```

**A call** is no send, because it lasts an hour and carries sound both ways. Its socket is a
runner's, in [outside access](outside-access.md#four-features-against-the-contract). Each tool that
the caller asks for is an ordinary action, with its own send.

## Constraints

### Starting

- Before each attempt the kernel checks, in one transaction: holds, `startBeforeMs`, the rules, then
  the places the approval covered. It then marks the attempt started.
- When `startBeforeMs` has passed and nothing went out, the send ends as `failed` with `tooLate`. It
  asks nobody and abandons nothing.
- The kernel ends such a send on time, during a pause too.
- When `startBeforeMs` has passed and an earlier attempt may have gone, no new attempt starts. The
  probe still runs, and `missing` then ends the send as too late.
- An open question about a send closes when `startBeforeMs` passes.
- An answer that comes in the same instant as the limit loses to it.

### Lanes

- An attempt or a probe takes one place in its lane from its start to its end.
- A send that is queued, held, waiting for you, unknown or still working takes no place.
- When the sends in one lane give different numbers, the smallest `atOnce` holds.
- The send that fell due first goes first within a lane.
- No limit covers all lanes together.
- A lane named by a subject joins every feature that names the same subject, and no feature learns
  of another.

### Ending

- At `timeLimitMs` the kernel aborts the attempt's signal and ends its network. Five seconds later
  it records the attempt as unknown and frees the lane, whether or not the code has returned.
- After that, the attempt's `read`, `write` and `network` refuse, and its late answer is dropped.
- A feature that wants to try again within seconds does so inside one attempt.
- `whenUnknown` applies only where the kernel would ask today: at once for `never` with no probe, on
  a probe's `unknown`, after the third unknown outcome in a row for a safe repeat, and once the
  service no longer keeps the key.
- With `fail`, the send ends as `failed` with `mayHaveGone`, and the reason says that no answer
  came.
- A refusal is never unknown. A place that nixie refused is a refusal when nothing had left yet, and
  unknown when a request of the same attempt had.

### Still working

- `StillWorkingError` needs a probe. From a send without one, it counts as an unknown outcome.
- The kernel probes at `lookAtMs`, and never sooner than 1 second from now.
- `working` adds nothing to the count of unknown outcomes, however often it comes.
- A probe that throws, or answers `unknown`, is asked again after 30 seconds, then 2, 8 and 30
  minutes. The fifth in a row follows `whenUnknown`.
- A stop or a forget ends the send as `abandoned` with `mayHaveGone`. `record` runs, so the feature
  can have its own worker tell the server to cancel.

### Probes

- A probe changes nothing outside, and answers `missing` only with proof.
- The kernel keeps a keyed digest of `foundID` for the feature. A second send that finds the same ID
  is `unknown`, because one text can't prove two sends.
- `isRestored` is true for a send that waited in the copy a store was restored from.

### Held sends

- A send with `runsWhileHeld` goes out during a pause of all nixie. It still waits for a hold on
  what it uses, and for the hold of a restored store.
- A send that a hold keeps answers a waiting caller at once, with `heldBy`.

### What arrives in the middle

| Arrives                  | Queued, or waiting for its lane                                            | An attempt is out                                                  | Still working                                          | A question is open                                                                 |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| a forget of the action   | abandoned, nothing went                                                    | The attempt ends. The outcome keeps the fact and none of the words | abandoned, may have gone                               | withdrawn. A send that may have gone keeps the answers "it happened" and "drop it" |
| a stop of the work       | abandoned, nothing went                                                    | The attempt ends and is recorded                                   | abandoned, may have gone                               | withdrawn, then as queued or unknown                                               |
| a pause                  | waits, and `startBeforeMs` still counts                                    | The attempt finishes. No repeat starts                             | no probe until you resume                              | stays open. An answer is kept until you resume                                     |
| a restore                | counts as one that may have gone, and waits until you resume               | as after a crash, with `isRestored`                                | probed once you resume, with `isRestored`              | asked again                                                                        |
| a year's expiry          | nothing to expire                                                          | nothing to expire                                                  | goes on                                                | stays open. Only results expire                                                    |
| a crash or restart       | goes on, with its lane worked out again                                    | unknown at the next start, then the probe                          | goes on at `lookAtMs`, or at once when that has passed | stays open                                                                         |
| a silent service         | nothing to see                                                             | ends at `timeLimitMs`, as unknown                                  | the probe ends at its limit, as unknown                | nothing to see                                                                     |
| the same request twice   | the action's own key makes it one send                                     | the same send, and the same key to the service                     | the same                                               | the first answer counts                                                            |
| an older store           | A missing field means the behaviour above for a send that declares nothing | unknown at the start, as today                                     | can't be there                                         | stays open                                                                         |
| an approval that expires | abandoned, nothing went                                                    | nothing to expire                                                  | nothing to expire                                      | closes. The send is abandoned, or unknown when an attempt may have gone            |

### Who hears about it

- Whoever asked hears the outcome, however late it comes.
- A service that is down when nixie starts holds back only the sends to it.
- A send that waits because the rules can't rule shows in nixie's health, as today.
- Web page fetches are the first real use, and mail the second. This piece is done when both run on
  it.

## Contracts shared with other pieces

| Contract                                                  | Owner                                    | Who uses it                                                  |
| --------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------ |
| `Send`, `ProbeResult`, `StillWorkingError`                | the kernel's sends                       | every feature that goes outside                              |
| `context.network`, `checkDestination`                     | [outside access](outside-access.md)      | every attempt and probe                                      |
| `HostPlan.whenUnknown`                                    | the kernel; the distribution sets it     | record 0019 names the setting                                |
| `Sending.heldBy`                                          | the kernel's sends                       | the assistant's tools word it, and the conversation shows it |
| The words for "may have gone", "too late" and "no answer" | the assistant's tools and the web client | from `mayHaveGone` and `tooLate`                             |
| A price, and a charge when no answer comes                | spending                                 | reads `failed` with `mayHaveGone` as a charge that stands    |

## What other pieces asked for

| Need                                                     | Answer                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| An attempt and a probe that say "still working"          | Provided as asked                                                                                       |
| A read that gets no answer fails                         | Provided as `whenUnknown`, with the distribution's setting when it is left out                          |
| One name for `whenUnknown`, `onUnknown` and `unanswered` | `whenUnknown`                                                                                           |
| A lane, and no send that stops the rest                  | Provided as asked. A name shared by features is a subject, because two features can't agree on a string |
| `staleAfterMs` on mail and texts                         | Provided as `startBeforeMs`, a time worked out from the intent and the approval                         |
| A probe that knows about a restore                       | Provided as asked                                                                                       |
| A limit on tries, and a ring that is never repeated      | Provided as `tries`                                                                                     |
| A notification during a pause                            | Provided as `runsWhileHeld`                                                                             |
| A probe that claims what it found                        | Provided as `foundID`                                                                                   |
| A total for payments                                     | Not here. Rules decide amounts                                                                          |
| A call from the kernel to cancel hour-long work          | Refused. The feature's worker does it after `record`, so the kernel needs no second kind of request     |

## Designer's calls and assumptions

- **The distribution decides about an unanswered read, and the standard one fails it.** This changes
  the line in record 0019 that asks you after three. A different answer from the owner changes
  `HostPlan.whenUnknown` and that line, and no contract. Turned down: `'ask'` in the kernel as the
  value when a send says nothing.
- **An attempt may take 60 seconds.** Most services answer in a few. Turned down: no limit, which
  let a silent service hold its place until a restart.
- **Four at once for each feature.** Turned down: one larger pool, which only needs more silent
  services to fill it.
- **A late send fails, and never asks.** The card said when it was approved, and you can ask again.
- **`missing` repeats even under `never`.** That is built, and proof that nothing arrived makes it
  safe.
- **A payment that may have gone is "unconfirmed", and asks nobody.** The wallet's probe does it, so
  another answer from the owner changes the wallet.
- **Assumes the lanes hold with real services.** A test ran a send in one lane while eight in
  another never answered. The builder repeats it with `timeLimitMs` on the manual clock.

## Accepted risks

- **A feature that names a lane for every site can run many at once.** You would see a busy machine,
  and the feature's author gives it one lane.
- **A server that says "working" for ever keeps its send open.** Its action shows as still working,
  and stopping the work ends it.
- **A failed read may have been answered.** The assistant hears that no answer came, and can read
  again.

## Builder decides

- How the kernel stores `tooLate` and the digests, and when it drops a digest.
- How the worker finds the next send in each lane.
- The wording of each reason.
- The names of internal functions, files and tests.

## Out of scope

- What the rules say about a place, and how the network is held to it.
  [Outside access](outside-access.md) owns both.
- Cards, approvals and how long a question stays open.
