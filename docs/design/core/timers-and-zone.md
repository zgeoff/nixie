# Timers and your time zone

- Decision records: [0062](../../decisions/0062-the-kernel-holds-mechanism.md),
  [0077](../../decisions/0077-no-bridge-packages.md)

Timers hold each time that a feature sets, once or on a schedule, and hand it to the feature when it
comes. A schedule in your zone follows the zone of your newest message, so 09:00 stays 09:00 where
you are. No damaged schedule can block a change of zone, and a repeat has a limit on how late it may
come.

## Shape

```mermaid
flowchart LR
  message[your newest message] --> zone[threads: readZone]
  home[the home zone in the settings] --> zone
  zone --> timers
  zone --> readers[time, reminders, rules, agent, tool surface]
  feature[a feature] -->|at, repeat, skip, postpone| timers
  timers -->|onDue, in one commit| feature
  time[the time feature] -->|time.at, time.repeats| waits[threads: waits]
  timers --> time
```

## Behaviours

"Built" means that the code does it today. The tests named are v1's, to carry across.

| v1                                                                                                          | v2                                                                                | v1 test                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reads your zone from your newest message that carries one, in any thread, else from the settings            | kept, built                                                                       | `it finds the zone of the newest owner message that carries one, in any thread`, `it finds no zone when no owner message carries one`                                    |
| A schedule with a zone of its own keeps it                                                                  | kept, built                                                                       | `it gives a schedule its own IANA zone`                                                                                                                                  |
| Fires once for each local date when the zone changes                                                        | kept, built                                                                       | `it fires once per local date when the zone changes between fires`                                                                                                       |
| Moves a skipped clock time to the first moment after the gap, and takes the first of a repeated one         | kept, built                                                                       | `it fires once per local day across a spring gap that skips the slot`, `it fires once per local day across an autumn repeat, at the first of the 2 times`                |
| Fires the newest missed time once, and counts the earlier ones                                              | kept, built                                                                       | `it counts every missed slot of a day of downtime and keeps the newest 20`                                                                                               |
| Skips a repeat more than half an interval late, one with catch-up off, and one outside its hours            | kept, built                                                                       | `it skips a slot beyond half the interval with too_late`, `it skips a late slot with catch_up_off when catch-up is off`                                                  |
| Fires a single time however late it is                                                                      | kept, built                                                                       | `it fires a one-shot first seeded after its time as a catch-up`                                                                                                          |
| Keeps a task's time during a pause of all of nixie, and applies the same rules for lateness when you resume | kept, built                                                                       | `it fires once as a catch-up when nixie resumes within half the interval of a slot that it held`, `it skips with too_late a slot that nixie held past half the interval` |
| Lists the times that came late or were skipped, each with a reason                                          | kept, built, `readPassed` below                                                   | `it reports a catch-up as late, with how late it came`, `it reports a skip with the newest slot that it covers`, `it leaves out a fire on time`                          |
| Holds a due reminder while all of nixie is paused, and delivers it when the conversation alone is paused    | kept, built                                                                       | `it writes nothing for a conversation target while nixie is paused`, `it fires into a conversation that its owner paused`                                                |
| Skips one time, or moves it to before the one after                                                         | kept, built                                                                       | `it waits while a snooze holds the slot`, `it fires the held slot once its hold ends, however late it is`                                                                |
| Refuses a schedule with no time in 400 days, or closer together than its caller allows                      | kept, built                                                                       | `check-schedule.test.ts`                                                                                                                                                 |
| Writes a schedule in words, such as "every weekday at 09:00 (Europe/Lisbon)"                                | kept, built. A single time names its zone too, because you may read it in another | `render-trigger.test.ts`                                                                                                                                                 |
| Says whether the time it gives came from your message's zone or the settings'                               | kept, built                                                                       | `it answers in the zone of the newest message`, `it answers in the configured default zone when no message carries a zone`                                               |
| Goes on after a failed round                                                                                | kept, built, and wider: one damaged schedule stops no other                       | `it keeps ticking after a failed tick`                                                                                                                                   |
| An edit of a schedule's words alone keeps its skip and its moved time                                       | kept, built                                                                       | `it leaves the watermark where it was when only the hash changes`                                                                                                        |

## Contracts

### Your zone

```ts
// The distribution. One reader goes to everything that reads a local time.
const threadsService = threads.create({ /* …existing */ homeZone: settings.homeZone });
const readZone = threadsService.readZone;

const timersService = timers.create({ readZone });
createTime({ readZone, readZoneSource: threadsService.readZoneSource });
createReminders({ readZone });
createConversation({ readZone });
createRules({ readZone, /* … */ });
createModelWords({ readZone, /* … */ }); // the agent's words for a model

// A context source and an idle wake get the zone that the step read.

await readZone(wired); // → 'Asia/Tokyo'

// The threads service. Newest is the last to arrive. A zone the runtime can't format is passed over.
readZone: (wired: WiredRead) => Promise<string>;
readZoneSource: (wired: WiredRead) => Promise<'message' | 'settings'>; // time.now says which
homeZone?: string; // 'UTC' when left out
```

What reads a time takes the first of these that is there:

1. an offset in the text, such as `+09:00`;
2. the zone that the schedule or the condition names;
3. `readZone`.

### A feature's times

```ts
threads: threads.messages.use(…),
times: timers.use<RemindersScope>({
  onDue: (tx, due) => deliverReminder(tx, due),
}),

await kit.uses.times.repeat(tx.wired, { key: `${reminderID}/dawn`, schedule, payload: {}, copies: [reminder] });

// copies: each subject the time serves. onDue gets the same list, to put on what it keeps.

// The feature's own times that came late or were skipped, newest first, 200 at most.
// With keyPrefix, only the times whose key starts with it.
await kit.uses.times.readPassed(wired, { sinceMs, keyPrefix: `${reminderID}/` });
// → [{ key: `${reminderID}/dawn`, dueAtMs, cameAtMs: null, missed: 0, reason: 'too-late' }]
// or, for one that came late, { …, cameAtMs: 1_790_000_000_000, reason: null }

// The time feature's, for the feature whose thread waits, such as tasks.
const time = createTime({ readZone, readZoneSource });
await time.readPassed(wired, { waitID, sinceMs }); // → [{ dueAtMs, cameAtMs, missed, reason }]
type PassReason = 'too-late' | 'catch-up-off' | 'outside-hours';

// What onDue answers. wait: whoever would hear the time still works, so the time stays due.
type DueResult = /* …existing */ { kind: 'wait' };
```

### One schedule type

```ts
import { checkSchedule, formatTiming, scheduleSchema, type Schedule } from '@heynixie/timers';

// In an operation's input or a trigger's match. It parses the shape, and describes each field.
const match = z.strictObject({ schedule: scheduleSchema });

// Each caller keeps its own least gap: 5 minutes for time.repeats, 15 for reminders by default.
checkSchedule(input.schedule, { nowMs, ownerZone: await readZone(tx.wired), minGapMinutes: 15 });
// → …existing

formatTiming({ schedule }, zone); // → 'every weekday at 09:00 (Europe/Lisbon)'
formatTiming({ at: dueAtMs }, zone); // → 'once on Fri 12 Mar at 09:00 (Europe/Lisbon)'
formatTiming: (timing: { schedule: Schedule } | { at: number }, zone: string) => string; // zone: what 'owner' means now
```

## Two cases that prove it

You live on UTC settings and write from Tokyo: "every day at 9, check the harbour webcam". The step
reads Tokyo from that message. The assistant sets
`{ repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner' }`, and the first time is 09:00 in
Tokyo.

Two days later you write from Lisbon at 08:30. Within a minute the worker sees that the zone moved
and arms each schedule in your zone again. Today's time has already come in Tokyo, so the local date
is handled, and the next one comes tomorrow at 09:00 in Lisbon. One other schedule can't be opened,
because its record is damaged. The worker reports it, moves the rest, and delivers what is due.

**A day off.** nixie is off from 02:00 to 20:00. The daily task of 03:00 is 17 hours late, more than
half its interval, so it passes with `too-late` and comes at 03:00 tomorrow. The reminder you set
once for noon comes at 20:00.

## Constraints

The zone:

- Your zone is the zone of your newest message to any thread. Opening a page sets nothing, and
  neither do words heard on a call.
- A forget of that message goes back to the message before it, and schedules follow.
- A message sent twice changes nothing.
- No feature, tool text or prompt holds a zone as a fixed string. The tool list says "the user's
  zone" and never its name, so a journey doesn't open a new transcript.
- A step reads the zone once, as it begins, and keeps it to its end.
- Text that a model has read keeps the zone it was first shown in. [The agent](./agent.md) keeps it
  with each record.
- A message with no zone, or one the runtime can't format, leaves the last good zone in force.

A change of zone:

- Schedules in your zone are armed again within 1 minute. A schedule with its own zone, a single
  time and a time you moved stay where they are.
- Each schedule moves in a write of its own. One that fails is logged with its key and tried again
  with a back-off, and the others move and fire in the same round.
- When `readZone` throws, a due time and the next one use the zone the schedule was last armed in.
  Setting a new time, skipping one or moving one in your zone then fails, and says so. The same
  timing set again under its key reads no zone.
- The worker delivers what is due even when the round of zone changes fails.

Due times:

- A feature's times come in the order they were due, and one that fails holds back no other. A
  repeat that missed several times keeps the place of the first, and names the newest as due.
- In a pause of all of nixie, a time comes only when a subject in the timer's `copies` was let
  through, such as a task that you resumed alone. A feature that offers a trigger gets the wait's
  `copies` in `onWaitSet`, and puts them on the timer it sets. A resume brings the waiting times at
  once, and a waiting time keeps no worker busy.
- A repeat that comes more than half its interval late passes, after downtime and after a pause. A
  single time comes however late. So does a time you moved, unless a later time of its repeat comes
  in its place.
- A repeat that comes while its last run still works waits for that run to end. nixie then applies
  the rules for a late time, so it starts, or passes with a reason. Several times that come
  meanwhile make one run.
- A time that waits counts no failed try. The worker looks at it again each minute, a second before
  it would be too late, and after a restart.
- A time that passes keeps why, in clear. `readPassed` gives it to the feature that set it, and
  gives those that came late too. A time is late when it came more than 60 seconds after it was due.
  nixie keeps no record of a time that its feature cancelled as it came.
- The time feature fires a trigger with `fromMs` as the time that was due, so a time that came
  before a wait's end is heard however late nixie delivers it.
- A hold on a subject in the timer's `copies` changes nothing. The feature decides in `onDue`.
- A time whose feature is absent stays pending, and comes when the feature is back.
- Setting a schedule again under the same key with the same timing keeps its start date, its skip,
  its moved time and its next time, and stores the new payload and `copies`. Two timings are the
  same when every field is, and a start date that was left out matches the one filled in before.
- The time feature keeps its timer when a wait is set again with the same schedule.
- Every timer about something you can forget names it in `copies`.

Words:

- `formatTiming` gives the same words for the same timing and zone. It names the implied day of a
  weekly or monthly schedule, and says "(skipping shorter months)" for day 29, 30 or 31.

## When something arrives in the middle

|                        | setting, skipping or moving a time                 | a time that comes due                                                                                              | a change of zone                                                                                                     |
| ---------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| a forget               | A subject in `copies` takes the timer with it      | The timer is gone, so nothing comes                                                                                | The zone of the message before it holds                                                                              |
| a pause                | An action goes on, by the rules                    | Waits, unless a subject in the timer's `copies` was let through. After you resume, the rules for a late time apply | Schedules move during a pause too                                                                                    |
| a crash or restart     | In the setter's commit                             | The handler's writes and the mark are one commit, so it comes once                                                 | Each schedule moved or not. The next round does the rest                                                             |
| a silent service       | nothing here calls out                             | `onDue` writes and never calls out                                                                                 | nothing here calls out                                                                                               |
| the same request twice | The same timing under the same key changes nothing | A handled time never comes again, in any zone                                                                      | The zones match, so nothing is written                                                                               |
| an older store         | No store is kept yet, so none holds an older shape | A pending time of any age comes by the same rules                                                                  | Schedules armed in the settings' zone move within a minute of the upgrade, to the zone of your newest stored message |

## Contracts shared with other pieces

| Contract                                                                             | Owner                                                  | Who relies on it                                                                                               |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `readZone`                                                                           | threads                                                | timers, time, reminders, the conversation, [rules](./rules.md), [the agent](./agent.md), the assistant's tools |
| `Schedule`, `scheduleSchema`, `checkSchedule`, `formatTiming`                        | timers                                                 | time, reminders, the pages that show a schedule                                                                |
| `readPassed`, `PassReason`                                                           | timers                                                 | tasks and reminders, whose pages show late and skipped times. Tasks reads them from the time feature           |
| `time.at`, `time.repeats`                                                            | the time feature                                       | tasks, and any thread through [`threads.wait`](./threads-and-triggers.md)                                      |
| The hourly look of `conversation.quiet` at the zone, also when it finds no next time | the conversation                                       | nobody else                                                                                                    |
| The zone on each message                                                             | the web client sends it, and the conversation keeps it | `readZone`                                                                                                     |

## Designer's calls and assumptions

- **Threads reads your zone.** It holds your messages to every thread. The conversation holds only
  its own, so a message to a task would be missed, and a distribution with no conversation would
  have no zone.
- **A schedule's words live in timers.** Tasks, reminders and the pages must read alike.
- **Threads keeps the zone of each of your messages in a table of its own.** An action that opened
  the message instead would name it as a source, and a forget of the message would erase the result
  of every action that read a local time. A forget takes the message's row with it.
- **`conversation.quiet` looks again within an hour.** Its timer comes at the next quiet moment, or
  an hour from now when that is sooner, so its window follows you to another zone.

## Accepted risks

- **A message written earlier in another zone and delivered late moves the zone back** until your
  next message.
- **`time.now` can answer in a newer zone than the step that asks.** Its answer carries the offset.
- **The timers and the transcript keep a zone's name in the clear,** and a forget of the message
  leaves it.
- **After you skip or move a time and change zone on the same day, an earlier time that day can be
  passed over,** and nothing reports it. v1 does the same.
- **A repeat passes with `too-late` when its last run ends in the final second of half the
  interval,** because the worker takes its last look a second before the limit.
- **An import brings no zone.** The home zone holds until your first message.

## Builder decides

- Where the tries of a failed zone change are kept. Memory is enough, because a restart may try
  again at once.
- The words of each field of `scheduleSchema`, starting from the time feature's.

## Out of scope

- How a task says that it still works: [threads and triggers](./threads-and-triggers.md).
- Quiet hours for notifications and calls: their own designs.
- A reminder that comes during a pause. v1 holds it until you resume, and so does v2. A feature that
  must act in a pause uses a worker of its own.

## Build order

1. `scheduleSchema` and `formatTiming`, moved out of the time and reminders features.
2. The half interval: drop `catchesUpAnyTime` from `pick-repeat-step.ts`, and change the 2 tests
   that expect a repeat however late. Keep the reason with each time that passes, and add
   `readPassed`.
3. The same timing under the same key, and the time feature's steady key.
4. One write for each schedule in a change of zone, and the zone to fall back on.
5. `readZone` and `readZoneSource` in threads, handed to every reader. The agent keeps the zone with
   each record first, or the first journey costs every prompt cache.

First tests: a damaged schedule beside a due one doesn't stop it; a daily time 17 hours late passes
with `too-late`; `readZone` that throws stops no due time.

## Done when

- [ ] Both cases above pass as tests on a real store, the first with the damaged schedule beside it.
- [ ] In a pause of all of nixie no time comes, but for a task that you resumed alone. In a pause of
      the conversation alone, a reminder does.
- [ ] The same schedule set on two days keeps its skip and its start date.
- [ ] A repeat that comes while its task works starts when the run ends within half the interval,
      and passes as `too-late` after that. It never starts beside the first.
- [ ] Nothing in the standard distribution takes a zone as a string but `homeZone`.
- [ ] `time.now` says whether its zone came from your message or the settings.
- [ ] Each v1 test named under Behaviours passes on v2.
