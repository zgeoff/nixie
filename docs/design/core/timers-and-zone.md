# Timers and your time zone

- Decision records: [0062](../../decisions/0062-the-kernel-holds-mechanism.md),
  [0077](../../decisions/0077-no-bridge-packages.md)

Timers hold each time that a feature sets, once or on a schedule, and hand it to the feature when it
comes. A schedule in your zone follows the zone of your newest message, so 09:00 stays 09:00 where
you are. The timers, the schedule rules and the time triggers are built. This design adds one shared
schedule type with its words, times that come during a pause, the read of your zone, and a zone
change that no damaged schedule can block.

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

| v1                                                                                                  | v2                                                   | v1 test                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reads your zone from your newest message that carries one, in any thread, else from the settings    | kept                                                 | `it finds the zone of the newest owner message that carries one, in any thread`, `it finds no zone when no owner message carries one`                                    |
| A schedule with a zone of its own keeps it                                                          | kept, built                                          | `it gives a schedule its own IANA zone`                                                                                                                                  |
| Fires once for each local date when the zone changes                                                | kept, built                                          | `it fires once per local date when the zone changes between fires`                                                                                                       |
| Moves a skipped clock time to the first moment after the gap, and takes the first of a repeated one | kept, built                                          | `it fires once per local day across a spring gap that skips the slot`, `it fires once per local day across an autumn repeat, at the first of the 2 times`                |
| Fires the newest missed time once, and counts the earlier ones                                      | kept, built                                          | `it counts every missed slot of a day of downtime and keeps the newest 20`                                                                                               |
| Skips a time more than half an interval late, one with catch-up off, and one outside its hours      | kept, built                                          | `it skips a slot beyond half the interval with too_late`, `it skips a late slot with catch_up_off when catch-up is off`                                                  |
| Fires a single time however late it is                                                              | kept, built                                          | `it fires a one-shot first seeded after its time as a catch-up`                                                                                                          |
| Keeps a task's time during a pause, and applies the same rules for lateness when you resume         | kept, built                                          | `it fires once as a catch-up when nixie resumes within half the interval of a slot that it held`, `it skips with too_late a slot that nixie held past half the interval` |
| Puts a due reminder in the conversation during a pause                                              | kept, `runsWhileHeld` below                          | None. Write one                                                                                                                                                          |
| Skips one time, or moves it to before the one after                                                 | kept, built                                          | `it waits while a snooze holds the slot`, `it fires the held slot once its hold ends, however late it is`                                                                |
| Refuses a schedule with no time in 400 days, or closer together than its caller allows              | kept, built                                          | `check-schedule.test.ts`                                                                                                                                                 |
| Writes a schedule in words, such as "every weekday at 09:00 (Europe/Lisbon)"                        | kept                                                 | `render-trigger.test.ts`                                                                                                                                                 |
| Goes on after a failed round                                                                        | kept, and wider: one damaged schedule stops no other | `it keeps ticking after a failed tick`                                                                                                                                   |
| An edit of a schedule's words alone keeps its skip and its moved time                               | kept                                                 | `it leaves the watermark where it was when only the hash changes`                                                                                                        |

## Contracts

### Your zone

```ts
// The distribution. One reader goes to everything that reads a local time.
const threadsService = threads.create({ /* …existing */ homeZone: settings.homeZone });
const readZone = threadsService.readZone;

const timersService = timers.create({ readZone });
createTime({ readZone });
createReminders({ readZone });
createConversation({ readZone });
createRules({ readZone, /* … */ });
agent.create({ readZone, /* … */ });

await readZone(wired); // → 'Asia/Tokyo'

// The threads service. Newest is the last to arrive. A zone the runtime can't format is passed over.
readZone: (wired: WiredRead) => Promise<string>;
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

  // Comes during a pause of all of nixie. Only for a handler that delivers a message or tidies up.
  runsWhileHeld: true,
}),

await kit.uses.times.repeat(tx.wired, { key: reminderID, schedule, payload: {}, copies: [reminder] });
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
formatTiming: (timing: Timing, zone: string) => string; // zone: what 'owner' means now
```

## A case that proves it

You live on UTC settings and write from Tokyo: "every day at 9, check the harbour webcam". The step
reads Tokyo from that message. The assistant sets
`{ repeat: { frequency: 'day', at: ['09:00'] }, zone: 'owner' }`, and the first time is 09:00 in
Tokyo.

Two days later you write from Lisbon at 08:30. Within a minute the worker sees that the zone moved
and arms each schedule in your zone again. Today's time has already come in Tokyo, so the local date
is handled, and the next one comes tomorrow at 09:00 in Lisbon. One other schedule can't be opened,
because its record is damaged. The worker reports it, moves the rest, and delivers what is due.

## Constraints

The zone:

- Your zone is the zone of your newest message to any thread. Opening a page sets nothing, and
  neither do words heard on a call.
- A forget of that message goes back to the message before it, and schedules follow.
- A message sent twice changes nothing.
- No feature, tool text or prompt holds a zone as a fixed string. The tool list says "the user's
  zone" and never its name, so a journey doesn't open a new transcript.
- A step reads the zone once, as it begins, and keeps it to its end.
- Text that a model has read keeps the zone it was first shown in.
- A message with no zone, or one the runtime can't format, leaves the last good zone in force.

A change of zone:

- Schedules in your zone are armed again within 1 minute. A schedule with its own zone, a single
  time and a time you moved stay where they are.
- A wait for a quiet conversation looks again at least once an hour.
- Each schedule moves in a write of its own. One that fails is logged with its key and tried again
  with a back-off, and the others move and fire in the same round.
- When `readZone` throws, each schedule keeps the zone it was last armed in, and due times still
  come.

Due times:

- A feature's times come in the order they were due, and one that fails holds back no other.
- With `runsWhileHeld`, a time comes within 1 minute during a pause of all of nixie. Without it, the
  time stays pending until you resume.
- `time.at` and `time.repeats` don't run while held, so no task opens during a pause.
- A hold on a subject in the timer's `copies` changes nothing. The feature decides in `onDue`.
- A time whose feature is absent stays pending, and comes when the feature is back.
- Setting a schedule again with the same timing keeps its skip, its moved time and its next time.
- Every timer about something you can forget has it in `copies`.

Words:

- `formatTiming` gives the same words for the same timing and zone. It names the implied day of a
  weekly or monthly schedule, and says "(skipping shorter months)" for day 29, 30 or 31.

## When something arrives in the middle

|                        | setting, skipping or moving a time                 | a time that comes due                                                                     | a change of zone                                                                   |
| ---------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| a forget               | A subject in `copies` takes the timer with it      | The timer is gone, so nothing comes                                                       | The zone of the message before it holds                                            |
| a pause                | An action goes on, by the rules                    | Comes with `runsWhileHeld`, else waits. After you resume, the rules for a late time apply | Schedules move during a pause too                                                  |
| a crash or restart     | In the setter's commit                             | The handler's writes and the mark are one commit, so it comes once                        | Each schedule moved or not. The next round does the rest                           |
| a silent service       | nothing here calls out                             | `onDue` writes and never calls out                                                        | nothing here calls out                                                             |
| the same request twice | The same timing under the same key changes nothing | A handled time never comes again, in any zone                                             | The zones match, so nothing is written                                             |
| an older store         | Stored timers have no change of shape              | A pending time of any age comes by the same rules                                         | Schedules armed in the settings' zone move at the first message that names another |

The worker runs during a pause and leaves the times that must wait. A schedule past half its
interval is then judged when you resume, as before.

## Contracts shared with other pieces

| Contract                                                      | Owner                                                  | Who relies on it                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `readZone`                                                    | threads                                                | timers, time, reminders, the conversation, [rules](./rules.md), [the agent](./agent.md), the assistant's tools |
| `Schedule`, `scheduleSchema`, `checkSchedule`, `formatTiming` | timers                                                 | time, reminders, the pages that show a schedule                                                                |
| `runsWhileHeld` on `timers.use`                               | timers                                                 | reminders, and the end of a call's ring                                                                        |
| `time.at`, `time.repeats`                                     | the time feature                                       | tasks, and any thread through [`threads.wait`](./threads-and-triggers.md)                                      |
| The zone on each message                                      | the web client sends it, and the conversation keeps it | `readZone`                                                                                                     |

## What the features asked for

| Asked                                           | Answer                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| A schedule type to use in a feature's own input | Provided as `scheduleSchema`. The least gap stays with `checkSchedule` |
| A schedule in words                             | Provided as `formatTiming`, which takes a single time too              |
| Your zone from your device                      | Provided as `readZone` on threads                                      |
| A reminder that comes during a pause            | Provided as `runsWhileHeld` on `timers.use`                            |
| Skip, postpone and the next times               | Built                                                                  |

## Designer's calls and assumptions

- **Threads reads your zone.** It holds your messages to every thread. The conversation holds only
  its own, so a message to a task would be missed, and a distribution with no conversation would
  have no zone.
- **A pause is the timer owner's choice.** A reminder only puts words in front of you. A task that
  starts work must wait.
- **A schedule's words live in timers.** Tasks, reminders and the pages must read alike.
- **`readZone` reads messages and keeps no index.** A measured search took about 2 ms over 10,000
  messages and 39 ms over 100,000, and it stops at the first message with a zone.
- **Assumes a schedule that can't be opened stops all the others today.** This rests on reading the
  worker: it moves every schedule in one write before it delivers what is due. Check it with a
  failing test first. The constraint holds whatever the test shows.

## Accepted risks

- **A message written earlier in another zone and delivered late moves the zone back** until your
  next message.
- **`time.now` can answer in a newer zone than the step that asks.** Its answer carries the offset.
- **The timers keep a zone's name in the clear,** and a forget of the message leaves it.
- **An import brings no zone.** The home zone holds until your first message.

## Builder decides

- How the worker finds the times that may come during a pause.
- The words of each field of `scheduleSchema`, starting from the time feature's.

## Out of scope

- What a task does when its time comes while it still works: tasks.
- Quiet hours for notifications and calls: their own designs.

## Open questions

None.
