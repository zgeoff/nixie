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
| Deliver a due reminder into the conversation while you pause nixie                                                                                        | kept    |                                                                                                                                                                                     |
| Mark the name and the note as a note's words, so the assistant never reads them as a message from you                                                     | kept    |                                                                                                                                                                                     |
| A setting turns reminders off, and a time that came due meanwhile counts as skipped                                                                       | dropped | The owner decided that a distribution leaves a feature out by not wiring it. A one-time reminder that came due meanwhile arrives late once the feature is back                      |
| Show memories related to a new reminder, and set the reminder even when that lookup fails                                                                 | changed | They arrive as context after the step, so reminders never learn that memory exists                                                                                                  |
| Change, set, skip, snooze and cancel run without asking, by the starter rules                                                                             | kept    |                                                                                                                                                                                     |
| A task can only list reminders                                                                                                                            | changed | The owner decided that a task may use every action unless it was narrowed, and that the rules are the limit. It sees only the reminders it set, and they arrive in the conversation |
| No way to erase a reminder's words                                                                                                                        | changed | You can forget one for good, as with every other record                                                                                                                             |

## In code

The operations replace the one-time ones. `reminders.edit` takes the place of
`reminders.reschedule`, because one call changes the words, the time or both.

```ts
await you.act('reminders.set', {
  name: 'Bins',
  note: 'Put the bins out',
  when: { schedule: { repeat: { frequency: 'weekly', byDay: ['tue'], at: ['19:00'] } } },
});
// { kind: 'set', reminderID: 'rem_4t7m', schedule: 'Every Tuesday at 19:00',
//   nextAtMs: [1799780400000, 1800385200000, 1800990000000] }

await you.act('reminders.edit', { reminderID, note: 'Bins, and the green one' });
await you.act('reminders.skip', { reminderID }); // { skippedAtMs, nextAtMs }
await you.act('reminders.snooze', { reminderID, untilMs }); // { nextAtMs }
await you.act('reminders.cancel', { reminderID });
await you.act('reminders.list', { include: 'waiting' });
await you.act('reminders.forget', { reminderID });
```

```ts
// The model writes a schedule in the same shape wherever nixie takes one.
const when = z.union([
  z.strictObject({ at: field.time() }),
  z.strictObject({ schedule: field.schedule() }), // NEW
]);

const set = kit.operation({
  description:
    'Sets a reminder for one time, or one that repeats, and returns its ID and its next times. ' +
    'When it comes due, you receive the note in the conversation. Use it to remind ' +
    '{{ owner.name }}, resume something you intend to do, or revisit a thought at a better time.',
  input: z.strictObject({ name: z.string().min(1), note: z.string().min(1), when }),
  content: ['name', 'note'],
  expiresAtMs: (input) => ('at' in input.when ? input.when.at : null),
  // …output, refusal, impact, check, describe

  apply: async (tx, input) => {
    const reminder = tx.newSubject('reminders.reminder');
    const key = `${reminder.id}/${tx.newID()}`;

    await tx.append({ kind: 'reminders.set', subject: reminder, clear: { key }, payload: input });

    await ('at' in input.when
      ? due.at(tx.wired, {
          key,
          dueAtMs: input.when.at,
          payload: { reminderID: reminder.id },
          copies: reminder,
        })
      : due.repeat(tx.wired, {
          key,
          schedule: input.when.schedule,
          payload: { reminderID: reminder.id },
          copies: reminder, // so a forget erases the timer's events too
        }));

    const nextAtMs = await due.readNext(tx.wired, key, 3);

    return done({
      kind: 'set',
      reminderID: reminder.id,
      schedule: formatWhen(input.when),
      nextAtMs,
    }); // NEW formatWhen
  },
});
```

When a time comes, the feature delivers one message and records it, in the timer's transaction:

```ts
const comeDue = threads.messages.type({
  value: z.object({
    name: field.ownerText(),
    note: field.ownerText(),
    setForMs: field.time(),
    late: z.string().nullable(),
    missed: z.int().nonnegative(),
  }),
  pickShownAs: () => 'reminder',
  formatWords: formatDueWords,
});
```

The assistant reads:

```text
Reminder: Put the bins out
Name: Bins
It was set for Tue 12 Jan, 19:00, London, and fired 1 h 39 min late.
You can handle this now, hand it to a task, set a one-off for later, or snooze or skip it.
```

| Event                                    | Holds in clear                           | Holds sealed                                |
| ---------------------------------------- | ---------------------------------------- | ------------------------------------------- |
| `reminders.set`, `reminders.edited`      | the timer's key                          | the name, the note and the time or schedule |
| `reminders.skipped`, `reminders.snoozed` | the time it moved from, and to           | nothing                                     |
| `reminders.delivered`                    | the time it was set for, and the message | nothing                                     |
| `reminders.cancelled`                    | nothing                                  | nothing                                     |

The table keeps one row for each reminder: its state, its timer key, the event that holds its words,
and its last 3 times.

- When the time or schedule changes, the edit cancels the old timer key and arms a new one. A timer
  key that fired never fires again.
- An edit of only the words keeps the key, so a skip or a snooze stands.
- A question about a skip expires at the time it would drop, and one about a snooze at that time or
  the new one, whichever is first. A late yes then never drops a different time.
- A repeat stays waiting after each delivery. Only a one-time reminder ends.
- A reminder forgotten before its time delivers nothing. Forgetting one also cancels its timer.
- The starter rules allow `reminders.skip` by name beside `reminders.cancel`, because a skipped time
  can't be undone.
- A refusal says what to change, such as "The fire after the next is Tue 19 Jan, 19:00, and a snooze
  must end before it."

## What it needs from the core

- **Timers:** one input field for a schedule, which any feature can use. A feature can't import the
  one that the time triggers hold today.
- **Timers:** a schedule in words, for results, cards and the page.
- **The agent layer:** a mark for words in a message that a model wrote, so the assistant never
  reads them as yours.
- **Timers:** a due time that arrives while you pause nixie, for a handler that only delivers a
  message.
- **The app's start:** your zone from your device, read at each use. The timers service already
  moves each repeat when the zone it reads changes.
- **The event log:** a rule for changing a stored event's shape. The name and the schedule are new
  fields on `reminders.set`, which an older store lacks.

Skipping, snoozing, catching up and reading the next times need nothing new. The timers service has
them.
