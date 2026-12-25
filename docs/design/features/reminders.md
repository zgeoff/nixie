# Reminders

A reminder is a note that comes back at a time, once or again and again. You ask for one in the
conversation, or the assistant sets one for itself, such as to look at something again on Friday.
When it comes due, it arrives in the conversation and wakes the assistant, which tells you, does
what it says, hands it to a task or puts it off. You can change its words or its time, skip or
snooze one time of a repeat, cancel it, or forget it. A page lists what is still to come.

## The whole feature in code

```ts
const set = await you.act('reminders.set', {
  name: 'Bins',
  note: 'Put the bins out',
  when: { schedule: { repeat: { frequency: 'weekly', byDay: ['tue'], at: ['19:00'] } } },
}); // or when: { at: 1799175600000 }
// { reminderID, timing: 'every Tuesday at 19:00 (Europe/Lisbon)',
//   next: ['2027-01-05T19:00+00:00', '2027-01-12T19:00+00:00', '2027-01-19T19:00+00:00'] }

await you.act('reminders.edit', { reminderID, note: 'Bins, and the green one' }); // the time stays
await you.act('reminders.skip', { reminderID }); // { skipped, next }
await you.act('reminders.snooze', { reminderID, untilMs }); // { next }
await you.act('reminders.cancel', { reminderID });
await you.act('reminders.list', {}); // { reminders, next }, the one set last first
await you.act('reminders.forget', { reminderID });
```

```ts
export function createReminders(options: ReminderOptions) {
  const kit = defineFeature<RemindersTables>()({
    name: 'reminders',
    subjects: { reminder: { shortIDPrefix: 'rem', forget: 'plain' } },
    migrations: REMINDER_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ due: reminderDue }),
      due: timers.use<RemindersScope>({ onDue: (tx, due) => ring(tx, due) }),
    },
  });

  // …ring, below, and kit.feature with the seven operations and one projection

  return { feature };
}
```

## How it stays apart from triggers and tasks

A reminder brings words back. A trigger wakes a thread and carries none of the assistant's words,
and a task does work on a thread of its own.

| What is wanted                           | What the assistant uses                       |
| ---------------------------------------- | --------------------------------------------- |
| "Remind me about the bins every Tuesday" | `reminders_set`, with a schedule              |
| A note to itself for Friday              | `reminders_set`, with one time                |
| "Compare tile prices every Monday"       | `tasks_create`, started by a time             |
| "Tell me when the carrier writes"        | `triggers_set`, on something that happens     |
| A task that has to go on at 09:00        | `triggers_set`, on a time, for its own thread |

So a note for the conversation at a time is always a reminder, whether it repeats or not. The texts
of the two tools have to say so, because nothing refuses the other way: a trigger on a time can
still wake the conversation. The assistant needs the same grant to start a task at a time. The words
that `reminders_set` and `reminders_list` have today send every repeat to `triggers_set` and
`triggers_list`.

## What changes from v1, and why

- **Lateness counts to when the reminder came,** in the assistant's view and in yours. For the
  assistant, v1 also counts the time that a reminder then waits to be read. You lose that part: a
  reminder that comes on time while the conversation is busy, or while its model is down, doesn't
  say that it waited. In v2 the words of a message are settled as it is delivered, before nixie
  knows when it will be read. The message still says what time it was set for, and the assistant
  sees when it came.
- **Related memories arrive as context after the step,** and no longer inside the result. Reminders
  then never learn that memory exists. [Memory](memory.md) lists the changes that it looks them up
  for.
- **An hourly repeat waits for its start date.** "Every hour from 1 March" starts on 1 March.
- **A single time that the clocks skip or repeat is refused.** This was asked for. v1 picks a time
  for you. The assistant can ask you, or
  [add an offset](../../architecture/times.md#the-users-zone).
- **A snoozed reminder is late only against the time you moved it to.** v1 counts from the time
  before the snooze.
- **An app turns reminders off by
  [not wiring them](../../decisions/0057-every-optional-feature-has-a-switch.md),** and v1 by a
  setting. An app in v2 chooses its features in code. In v1, a time that came due while they were
  off is skipped. Here a one-time reminder comes late once they are back, and says how late, so none
  is lost.

Two things are additions, and both were asked for:

- **You can forget a reminder.** A forget takes the reminder, its timer and the messages it
  delivered.
- **A task can set and change reminders.** In v1 a task can only list them. Your rules are the limit
  on a task, and whoever starts one can still leave these actions out. The reminder arrives in the
  conversation, whoever set it.

Everything else stays as in v1. These are easy to overlook:

- A reminder whose words can't be read isn't on the list, because it has no text to show.
- The next times in a result read in the reminder's own zone, when it has one, and else in yours.
- New words alone keep the schedule going, with a skipped or snoozed time.
- A repeat can have hours of its own, such as 09:00 to 17:00, and it can skip a time that was
  missed.
- A reminder interrupts. None waits for a quiet moment.
- A pause of all of nixie holds a reminder back. A pause of the conversation alone lets it arrive.
- A one-time reminder that came stays on the list for 24 hours.
- The list starts with the reminder that was set last, and an edit doesn't move one.
- The assistant reads a long list in pages. The page in the web client shows it whole.
- The message gives the time it was set for in the reminder's own zone, when it has one.
- One press on the page cancels a reminder, with no second question.
- No change to a reminder asks you, whether it sets, edits, moves, snoozes, skips or cancels one. An
  edit that moves one counts as undoable for your rules, because another edit moves it back. A
  snooze doesn't.
- The setting `reminders_min_gap_minutes` holds the least time between two times of a repeat, 15
  minutes by default. It stands in [the settings file](deployment.md#images-and-settings).

### What shouldn't come along

- **The move of old scheduled definitions into reminders at each start.** It served one upgrade of
  v1.

## The detail a builder needs

### Setting one, and its time coming

```ts
// In the apply of reminders.set. The timer's key is the reminder's ID, for good.
const reminder = tx.newSubject('reminders.reminder');
const timer = { key: reminder.id, payload: {}, copies: [reminder] };

await tx.append({
  kind: 'reminders.set',
  subject: reminder,
  copies: [],
  payload: { name, note, when },
});

await ('at' in when
  ? kit.uses.due.at(tx.wired, { ...timer, dueAtMs: when.at })
  : kit.uses.due.repeat(tx.wired, { ...timer, schedule: when.schedule }));

// When a time comes, in the timer's own commit.
await kit.uses.messages.deliver(tx.wired, options.threadID, 'due', {
  key: `${due.key}/${due.dueAtMs}`, // a key delivers once, so each time of a repeat needs its own
  value: { name, note, setFor, late }, // the last two are words, and `late` is null when on time
  copies: [reminder],
  wake: true,
  dueAtMs: due.dueAtMs,
});

await tx.append({ kind: 'reminders.delivered', subject: reminder }); // NEW: no payload
```

### Wiring

```ts
// The standard app.
const reminding = createReminders({
  threadID: CONVERSATION_THREAD_ID,
  readZone: threading.readZone,
  minGapMinutes: settings.reminders_min_gap_minutes, // NEW, this feature's: 15 by default
});

// Who may call what. `threads` is the conversation and the tasks.
'reminders.set': ['you', ...threads],
'reminders.list': ['you', ...threads],
'reminders.edit': ['you', ...threads], // NEW, in place of reminders.reschedule
'reminders.skip': ['you', ...threads], // NEW
'reminders.snooze': ['you', ...threads], // NEW
'reminders.cancel': ['you', ...threads],
'reminders.forget': ['you'],

// The starter rules. `allow-undoable-changes` already lets a set and an edit through.
{
  name: 'allow-reminder-cancel',
  ruling: 'allow',
  effects: ['reminders.cancel', 'reminders.skip', 'reminders.snooze'], // the last two are NEW
  impact: { destinations: 'none' },
}
```

### Operations

```ts
const when = z.union([
  z.strictObject({ at: field.time() }),
  z.strictObject({ schedule: scheduleSchema }), // from @heynixie/timers
]);

// next: up to 3 times as text, in the schedule's zone, such as '2027-01-05T19:00+01:00'
type Changed = { reminderID: string; timing: string; next: string[] };

type Listed = {
  reminderID: string;
  name: string;
  note: string;
  timing: string; // formatTiming, from @heynixie/timers
  state: 'scheduled' | 'delivered';
  nextAtMs: number | null;
  cameAtMs: number[]; // the last 3 times it came, oldest first
};
```

| Operation          | Input                                | Output                                | Undoable |
| ------------------ | ------------------------------------ | ------------------------------------- | -------- |
| `reminders.set`    | `name`, `note`, `when`               | `Changed`                             | yes      |
| `reminders.edit`   | `reminderID`, any of the three above | `Changed`                             | yes      |
| `reminders.skip`   | `reminderID`                         | `Changed`, and `skipped`              | no       |
| `reminders.snooze` | `reminderID`, `untilMs`              | `Changed`                             | no       |
| `reminders.cancel` | `reminderID`                         | `{ reminderID }`                      | no       |
| `reminders.list`   | `after`, for a later page            | `{ reminders: Listed[], next }`       | a read   |
| `reminders.forget` | `reminderID`                         | `mayLeaveQuotes`, as it returns today | no       |

- No operation has a destination. Each one that takes a `reminderID` names it in `uses`.
- `content` is `name` and `note` for a set and an edit, so no rule reads them, and memory gets their
  text.
- The name and the note need at least one character that isn't a space. Both are
  `field.modelText()`, in the input, the list and the message, because the assistant writes them.
- `list` returns the reminders still to come and the one-time ones that came in the last 24 hours.
  It leaves out the cancelled ones and any whose words can't be read. It sorts by `set_seq`, the
  highest first. `pickPageEntries` from `@heynixie/threads` cuts a page at 20,000 bytes and always
  gives at least one reminder. `next` is the last one's `set_seq`, or null on the last page, and the
  next call passes it as `after`.
- Every caller sees every reminder. The option `seesAll` and the stored `ownerID` go, because the
  conversation and the tasks act as one actor, so the two only hide your own reminders from the
  assistant.

**What is refused.** A wrong field comes back as `invalid` with its path, before any card: a time
that has passed, an edit that passes none of its three fields, and what `checkSchedule` refuses, in
its own sentence. The other refusals carry a `kind` and a `sentence`, as `time.skip` does:

| Kind                           | When                                                                |
| ------------------------------ | ------------------------------------------------------------------- |
| `not-found`                    | no reminder has the ID, or its words can't be read                  |
| `delivered`, `cancelled`       | it came, or was cancelled, so nothing but a forget works on it      |
| `comes-once`                   | a skip or a snooze of a one-time reminder. Edit or cancel it        |
| `past`, `not-later`, `too-far` | a snooze, by `checkPostpone`. The last two name the time in the way |
| `past`                         | a set or an edit that you approve after its time                    |
| `no-next-time`                 | a skip or a snooze of a repeat with no time left                    |

**Cards.** Each shows the name, the note, the time in words and the next time. On a set or an edit
you can change the name, the note and a single time, and a schedule shows in words only. A card for
a set closes at its time. A card for a skip closes at the time it would drop, and one for a snooze
at that time or at `untilMs`, whichever is first. An edit, a skip, a snooze and a cancel each close
the other cards about that reminder, and so does a one-time reminder that comes.

### Changing the time

- An edit with no `when` leaves the timer alone.
- An edit with a `when` of the same kind sets the timer again under the same key. The timers keep a
  skip and a snooze when the
  [schedule is the same](../../architecture/times.md#setting-a-schedule-again), also when one of the
  two writes out `interval: 1`.
- An edit from one time to a schedule, or back, cancels the timer first.
- Pass the schedule to the timers as it was given, with no start date filled in.

### What is stored

| Event                               | In clear | Sealed                               |
| ----------------------------------- | -------- | ------------------------------------ |
| `reminders.set`, `reminders.edited` | nothing  | the name, the note and `when`, whole |
| `reminders.delivered`               | nothing  | nothing (NEW: two IDs today)         |
| `reminders.cancelled`               | nothing  | nothing                              |

An edit stores all three fields again, so the newest event is enough to read a reminder. A skip and
a snooze append nothing here, because the timers record both. The times a reminder came, in
`recent_ms` and `delivered_at_ms`, are the `atMs` of its `reminders.delivered` events.

```ts
interface ReminderItemsTable {
  reminder_id: string;
  content_event_id: string; // the newest set or edit
  repeats: 0 | 1;
  state: 'scheduled' | 'delivered' | 'cancelled'; // a repeat stays scheduled after each delivery
  created_at_ms: number;
  set_seq: number; // of the first set, so an edit keeps the place on the list
  delivered_at_ms: number | null; // of a one-time reminder
  recent_ms: string; // JSON: the last 3 times it came
}
```

Only the timers know the next time, so read it with `readNext` and keep no copy. Add one migration
that drops and makes the table again. No released version has written a store, so no reader of
today's shape stays.

### What the assistant is told

The message holds the note and the name, each a `field.modelText()`, so neither passes for your
words. It then says what time the reminder was set for, how late it is when that is over a minute,
and that the assistant can handle it now, hand it to a task, set another for later, or snooze or
skip it. In your own view, `formatUserWords` leaves that last part out. When the words can't be
read, the reminder still comes, and says so.

`setFor` and `late` are plain text, written at the delivery. `formatDueTime` writes `setFor`, in the
schedule's zone when the schedule names one, and in yours otherwise. `formatGap` writes `late`, such
as "1 h 39 min", from `due.dueAtMs` to `tx.nowMs`.

### The page

Each reminder shows its name, its note, its time in words, its next time and the last 3 times it
came. One that waits has a cancel button, which cancels at the first press. One that came says so,
and every one can be forgotten. The page follows `next` until it has the whole list. It sets and
edits nothing, as in v1: you ask in the conversation. It reads the list again on events that start
with `reminders.` and `timers.repeat-`, because a skip or a change of your zone moves a next time.

### When something arrives in the middle

| Arrives                     | What happens                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| a forget                    | The timer goes with the reminder, so nothing comes                                         |
| the end of a pause          | A one-time reminder and a snoozed time come. A repeat comes, or passes when it is too late |
| a crash as it comes due     | The message, the event and the timer's mark are one commit, so it comes once               |
| a thread that takes nothing | The reminder stays scheduled, and the timers try it again                                  |

[Times and your zone](../../architecture/times.md) owns lateness, missed times and a change of zone.

## How it's built

One-time reminders are built: set, move, cancel, list, forget, the delivery, the page and the import
of v1's one-time ones. The timers already repeat, skip, snooze and give the next times, and start an
hourly repeat on its start date. What is left:

1. Store a name, a note and `when`, with the new table. Change `migration/v1-reminders` in the same
   pull request, because it writes these events. It joins the name and the note into one text today,
   and has to keep them apart.
2. Add repeats to the set and the delivery, then `edit` in place of `reschedule`, `skip` and
   `snooze`.
3. Import v1's repeats, in `migration/v1-reminders`. Today one that still waits stops
   [the whole import](import-from-v1.md). Bring over the name, the note, the schedule and the last 3
   times it came. Then set its timer as you, with one `reminders.edit` that starts from the time v1
   last handled. The timers never start later than now, so when v1 skipped a time that is still to
   come, skip each time up to it with `reminders.skip`. Then move a snoozed time with
   `reminders.snooze`. Your activity shows these actions for each repeat. When a snooze ended after
   v1 stopped, snooze that time to a moment just after the import, so the reminder comes at the
   first start. Without the snooze, a repeat that is late by more than half its interval is dropped.
4. Change the grants, the starter rule and the tools' words in `apps/nixie`, and the grants in
   `apps/small`. Take `seesAll` out of both.
5. Finish the page. Take the two entries on reminders out of `expected-differences.json` in
   `migration/v1-comparison`, apart from the differences that this page names.

Port the cases of these tests of v1, on `main`:

- `modules/reminders/src/tool/*.test.ts`, one file for each operation
- `modules/reminders/src/reminder/check-reminder-trigger.test.ts`
- `modules/sessions/src/inbox/render-reminder-notice.test.ts`
- `modules/sessions/src/inbox/format-reminder-lateness.test.ts`, without the cases of a reminder
  that waits to be read
- `apps/web/src/components/reminder-notice.test.tsx`
- `apps/web/src/routes/reminders.browser.test.ts`

Write these first, each on a real store:

- A daily reminder comes on two days, as two messages.
- An edit of the note keeps a skipped time skipped, and so does the same schedule with
  `interval: 1`.
- A forget between two times of a repeat leaves no timer, and takes the message that came.
- A list with one damaged reminder shows the others.
- A list too long for one page gives every reminder once over its pages, the newest first.
- A one-time reminder that came due while nixie was off for an hour says that it is an hour late.
- A daily reminder of v1, with its next time skipped, comes over and next comes the day after.

The `reminders` journey of `bun verify` proves it on the real screens. Its scripted reply takes a
name and a note, with minutes or a schedule. Set a weekly reminder, see it on the page, move the
clock to its time, see it arrive and stay on the page with a new next time, then cancel it.
