# Reminders

A reminder is a note that comes back at a time you or the assistant chose, once or again and again.
When it comes due, the assistant receives it in the conversation and decides what to do with it. The
assistant also sets reminders for itself, to resume work or revisit a thought.

This is an early sketch. It tests the core contracts, and the feature gets its full design before it
is built.

## Behaviours

| Behaviour in v1                                                                                                                                           | In v2   | Why, when changed                                                                                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Set a reminder for one time, and refuse a time that has passed                                                                                            | kept    |                                                                                                                                                                                     |
| Repeat on a schedule, with times at least 15 minutes apart by default                                                                                     | kept    |                                                                                                                                                                                     |
| Each schedule reads in your zone unless it names its own, and moves when your zone moves                                                                  | kept    |                                                                                                                                                                                     |
| A name beside the note, both plain text                                                                                                                   | kept    |                                                                                                                                                                                     |
| Setting or changing one returns the schedule in words and its next 3 times                                                                                | kept    |                                                                                                                                                                                     |
| Change the name, note or time in one call; new words alone keep the schedule going                                                                        | kept    |                                                                                                                                                                                     |
| Skip the next time of a repeat, and say which time it dropped                                                                                             | kept    |                                                                                                                                                                                     |
| Snooze the next time of a repeat, to a time after it and before the one that follows                                                                      | kept    |                                                                                                                                                                                     |
| Refuse skip and snooze for a one-time reminder, and point to the change or the cancel                                                                     | kept    |                                                                                                                                                                                     |
| Cancel, and refuse a second cancel with what became of it                                                                                                 | kept    |                                                                                                                                                                                     |
| List what waits, the newest set first, plus one-time reminders that came in the last 24 hours. The assistant reads it in pages, and the page shows it all | kept    |                                                                                                                                                                                     |
| The page shows the name, the note, the schedule, the next time, the last 3 times, whether a one-time reminder came, and a cancel button                   | kept    |                                                                                                                                                                                     |
| Tell the assistant the time it was set for, and how late it came when that is over a minute                                                               | kept    |                                                                                                                                                                                     |
| Tell the assistant it can handle the reminder now, hand it to a task, or snooze or skip it                                                                | kept    |                                                                                                                                                                                     |
| Catch up once on times missed while nixie was off, or skip them when the schedule says so                                                                 | kept    |                                                                                                                                                                                     |
| Skip a repeat that comes more than half its interval late. A one-time reminder and a snoozed time come however late                                       | kept    |                                                                                                                                                                                     |
| Hold a due reminder while all of nixie is paused, and deliver it when you resume. A pause of the conversation alone lets it in                            | kept    |                                                                                                                                                                                     |
| Mark the name and the note as a note's words, so the assistant never reads them as a message from you                                                     | kept    |                                                                                                                                                                                     |
| A setting turns reminders off, and a time that came due meanwhile counts as skipped                                                                       | dropped | The owner decided that a distribution leaves a feature out by not wiring it. A one-time reminder that came due meanwhile arrives late once the feature is back                      |
| Show memories related to a new reminder, and set the reminder even when that lookup fails                                                                 | changed | They arrive as context after the step, so reminders never learn that memory exists                                                                                                  |
| Change, set, skip, snooze and cancel run without asking, by the starter rules                                                                             | kept    |                                                                                                                                                                                     |
| A task can only list reminders                                                                                                                            | changed | The owner decided that a task may use every action unless it was narrowed, and that the rules are the limit. It sees only the reminders it set, and they arrive in the conversation |
| No way to erase a reminder's words                                                                                                                        | changed | You can forget one for good, as with every other record                                                                                                                             |

## In code

```ts
const { feature } = createReminders({ readZone, conversationThreadID, minGapMinutes: 15 });

await you.act('reminders.set', {
  name: 'Bins',
  note: 'Put the bins out',
  when: { schedule: { repeat: { frequency: 'weekly', byDay: ['tue'], at: ['19:00'] } } },
});
// { kind: 'set', reminderID: 'rem_4t7m', timing: 'every Tuesday at 19:00 (Europe/London)',
//   nextAtMs: [1799780400000, 1800385200000, 1800990000000] }

await you.act('reminders.edit', { reminderID, note: 'Bins, and the green one' });
await you.act('reminders.skip', { reminderID }); // { skippedAtMs, nextAtMs }
await you.act('reminders.snooze', { reminderID, untilMs }); // { nextAtMs }
await you.act('reminders.cancel', { reminderID });
await you.act('reminders.list', { include: 'waiting' });
await you.act('reminders.forget', { reminderID });
```

```ts
import { checkSchedule, formatTiming, scheduleSchema } from '@heynixie/timers';

const when = z.union([
  z.strictObject({ at: field.time() }),
  z.strictObject({ schedule: scheduleSchema }),
]);

const set = kit.operation({
  description:
    'Sets a reminder for one time, or one that repeats, and returns its ID and its next times. ' +
    'When it comes due, you receive the note in the conversation. Use it to remind ' +
    '{{ owner.name }}, resume something you intend to do, or revisit a thought at a better time.',
  input: z.strictObject({ name: z.string().min(1), note: z.string().min(1), when }),
  content: ['name', 'note'], // what a source of context gets as the text that changed
  expiresAtMs: (input) => ('at' in input.when ? input.when.at : null),
  // …output, refusal, impact, describe, and a check that calls checkSchedule with minGapMinutes

  apply: async (tx, input) => {
    const reminder = tx.newSubject('reminders.reminder');
    const timer = { key: reminder.id, payload: {}, copies: [reminder] };

    await tx.append({ kind: 'reminders.set', subject: reminder, payload: input });

    await ('at' in input.when
      ? kit.uses.times.at(tx.wired, { ...timer, dueAtMs: input.when.at })
      : kit.uses.times.repeat(tx.wired, { ...timer, schedule: input.when.schedule }));

    return done({
      kind: 'set',
      reminderID: reminder.id,
      timing: formatTiming(input.when, await options.readZone(tx.wired)),
      nextAtMs: await kit.uses.times.readNext(tx.wired, reminder.id, 3),
    });
  },
});
```

When a time comes, `onDue` delivers one message and appends `reminders.delivered`, in the timer's
own commit:

```ts
times: timers.use<RemindersScope>({ onDue: (tx, due) => deliverReminder(tx, due) }),

const comeDue = threads.messages.type({
  value: z.object({
    name: field.modelText().nullable(), // the package puts each in a block with a random ID
    note: field.modelText(),
    setForMs: field.time(),
    late: z.string().nullable(),
    missed: z.int().nonnegative(),
  }),
  pickShownAs: () => 'reminder',
  formatWords: formatDueWords, // marks neither, because they come marked
});
```

The assistant reads this, with the note and the name each in a marked block:

```text
Reminder: Put the bins out
Name: Bins
It was set for Tue 12 Jan, 19:00, London, and fired 1 h 39 min late.
You can handle this now, hand it to a task, set a one-off for later, or snooze or skip it.
```

| Event                                    | Holds in clear                           | Holds sealed                                |
| ---------------------------------------- | ---------------------------------------- | ------------------------------------------- |
| `reminders.set`, `reminders.edited`      | nothing                                  | the name, the note and the time or schedule |
| `reminders.skipped`, `reminders.snoozed` | the time it moved from, and to           | nothing                                     |
| `reminders.delivered`                    | the time it was set for, and the message | nothing                                     |
| `reminders.cancelled`                    | nothing                                  | nothing                                     |

An older store has `reminders.set` events with one text and one time. The one parser of the kind
reads that text as the note, the time as `{ at }`, and a missing name as none. A timer set before
keeps its key, which the table holds for each reminder.

- An edit sets the timer again under the same key. The same timing keeps a skip and a snooze, and a
  new one replaces them. An edit from a repeat to one time, or back, cancels the old timer first.
- A question about a skip expires at the time it would drop, and one about a snooze at that time or
  the new one, whichever is first. A late yes then never drops a different time.
- A repeat stays waiting after each delivery. Only a one-time reminder ends, and one that came can't
  be changed.
- The last 3 times on the page join the deliveries with `readPassed`, so a time that passed shows
  with its reason, such as "too late".
- A refusal says what to change, such as "The fire after the next is Tue 19 Jan, 19:00, and a snooze
  must end before it."
- The starter rules allow `reminders.skip` by name beside `reminders.cancel`, because a skipped time
  can't be undone.
- The web module's `describeForget` says how many messages in the conversation go with a reminder.

## When something arrives in the middle

| Arrives                 | What happens to a reminder                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| a forget                | Its timer, its delivered messages and the action that set it lose their words, and nothing comes |
| a pause of all of nixie | It waits. On resume, one for a single time comes, and a repeat comes or passes by how late it is |
| a crash as it comes due | The message, the event and the timer's mark are one commit, so it comes once                     |
| the same request twice  | One reminder, by the action's key                                                                |
| a change of your zone   | The next time moves, and a local date that was handled never comes again                         |
| a silent service        | Nothing here calls out                                                                           |

## Core designs it uses

- [Times and the user's zone](../../architecture/times.md): times, schedules, words and `readZone`.
- [Threads and triggers](../core/threads-and-triggers.md): the message to the conversation.
- [The agent](../core/agent.md): related memories after a change.
- [Stored shapes](../core/stored-shapes.md): the parser that reads older reminders.
- [Events and forgetting](../core/events-and-forgetting.md) and
  [the web client](../core/web-client.md): a forget, and what the page says first.
- [Rules](../core/rules.md) and [cards and answers](../../architecture/cards-and-answers.md): asking
  first.
