# Tasks

A task is work the assistant hands to a thread of its own, with a brief, limits and its own set of
tools. It runs now, later, or each time a trigger fires, and its report comes back to the
conversation. You can watch it, talk to it, pause it or stop it from its page.

A **one-off** ends when its work does. With a repeating trigger, it starts fresh each time. An
**ongoing** task keeps one thread, so it remembers its earlier runs, and rests between them.

## Behaviours

| v1                                                                                                                                                                                   | v2                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a task from a name and a brief, and read its report as a message                                                                                                               | Kept, built                                                                                                                                                                                                                                                                                               |
| Run a task once later, or on a schedule                                                                                                                                              | Changed: any trigger that a feature offers starts a task, time included. Built                                                                                                                                                                                                                            |
| Two running tasks can share a name                                                                                                                                                   | Changed: a name is unique among tasks that have not ended, because two tasks under one name did the same work twice. Built                                                                                                                                                                                |
| A task gets time and task tools unless the starter lists more, and no memory                                                                                                         | Changed: a task gets every tool a task may hold, and memory, unless the starter narrows it. The rules are the limit. Built                                                                                                                                                                                |
| A task never gets more tools, skills, memory or accounts than its starter holds                                                                                                      | Kept. Built for tools                                                                                                                                                                                                                                                                                     |
| Choose the model, and refuse one that does not exist                                                                                                                                 | Kept, open. The names are the task models you chose                                                                                                                                                                                                                                                       |
| Choose which skills it may read                                                                                                                                                      | Kept, open, as a limit on what the task run may use                                                                                                                                                                                                                                                       |
| Leave out the persona or memory, such as for a cold read                                                                                                                             | Kept, built                                                                                                                                                                                                                                                                                               |
| A scheduled task may write the assistant's own notes, once you approve its definition. A task started from the conversation may not                                                  | Kept, open: name memory's own-note action in `actions`, on a task with a trigger. The start then asks you, through an effect of its own                                                                                                                                                                   |
| The report wakes the assistant, waits for its next turn, or is not sent. A failed task run on a trigger always wakes it                                                              | Kept, open. A task that starts now wakes it by default, and one on a trigger waits                                                                                                                                                                                                                        |
| A task asks a question, which opens a wait even with no wake, except in a scheduled task. It goes on when the answer comes                                                           | Kept, open. Without a wait, the task run ends with the question and the answer finds no task                                                                                                                                                                                                              |
| A task and the conversation, or two tasks, wake each other only so many times in a row                                                                                               | Kept, built in threads                                                                                                                                                                                                                                                                                    |
| A task asks you to approve an action, and its task run stays open for the answer                                                                                                     | Kept, built                                                                                                                                                                                                                                                                                               |
| Keep a task open for follow-up work, then close it                                                                                                                                   | Changed: an ongoing task does this, and `tasks.stop` closes it. Built                                                                                                                                                                                                                                     |
| A task cannot close itself. The assistant or you can                                                                                                                                 | Changed: an ongoing task may end itself with a reason, so it does not spend money after its work is over. Built                                                                                                                                                                                           |
| Limits on turns and dollars, with a default and a maximum. A start above the maximum is refused. A task at its limit pauses until you raise it, and a raise keeps what it has spent  | Kept, built as `tasks.limits`, `tasks.set-limits` and `tasks.raise-limits`. The page is open                                                                                                                                                                                                              |
| A report and a limit in one step: the report goes out, and the task still pauses                                                                                                     | Kept, open                                                                                                                                                                                                                                                                                                |
| A step that fails is tried again after a delay. After too many in a row, or at once when the model refuses the request, the task fails and the assistant hears the last error        | Kept. Built with the agent's retries, which also cover a model service that goes silent                                                                                                                                                                                                                   |
| A task whose answer reports no usage counts it as free                                                                                                                               | Changed: a dollar-limited task holds there, because a limit that cannot count is no limit. Built                                                                                                                                                                                                          |
| A job's definition file caps how often a task run may use one tool. A rejected call counts                                                                                           | Changed: the assistant or you set the cap with the task, because v2 has no definition files. Open                                                                                                                                                                                                         |
| Change a schedule in place, and undo a change or a removal. Only you can undo                                                                                                        | Kept, open                                                                                                                                                                                                                                                                                                |
| A schedule fires at least 5 minutes apart, catches up on a missed time, and skips one while the task still runs                                                                      | Changed: a time that comes while the task still works waits. When the task run ends, nixie checks the schedule again, and starts the next one only if the time is still inside its hours and not too late. Several waiting times make one task run. A time more than half its interval late passes. Built |
| List past task runs with the outcome, the report and why one failed, and the times that came late or were skipped, with why                                                          | Kept, open                                                                                                                                                                                                                                                                                                |
| Read a task's whole brief, its next run and what it waits for                                                                                                                        | Kept, open                                                                                                                                                                                                                                                                                                |
| Each task has a page with its steps, a box to message it yourself, pause, resume, interrupt and stop. A stop cancels its queued actions, and the page lists them first               | Kept, open                                                                                                                                                                                                                                                                                                |
| A pause waits for the step that runs. A paused task skips its scheduled times, and a pause of all of nixie keeps them. Resuming one task lets it run through a pause of all of nixie | Kept, open. The resumed task gets its scheduled times too, in a pause of the rest                                                                                                                                                                                                                         |
| After a restart, nixie records the step that was cut off, and runs the times that came due                                                                                           | Kept, built                                                                                                                                                                                                                                                                                               |
| A task's accounts are fixed when it is defined, so an account you connect later never joins it                                                                                       | Kept, open, through the task run's limit on what it may use                                                                                                                                                                                                                                               |
| Forgetting a memory clears the transcript of each task that could have read it                                                                                                       | Changed: [forgetting is narrow](../../decisions/0072-forget-is-narrow.md), so it erases the results that opened the item. Built                                                                                                                                                                           |
| Memories related to a new task come with its result                                                                                                                                  | Changed: they come as context after the step, when [memory](memory.md) is installed                                                                                                                                                                                                                       |
| A name has up to 80 characters and a brief up to 8,000                                                                                                                               | Changed: 120 and 20,000. Built                                                                                                                                                                                                                                                                            |
| An interrupted task goes on by itself                                                                                                                                                | Changed: it waits for the next message. Built                                                                                                                                                                                                                                                             |
| A job names the places its calls may reach, and a yes to the job covers them                                                                                                         | Changed: your [rules](rules.md) name the task and the place, so one page shows every grant. A weekly task that mails you asks each time until a rule covers it                                                                                                                                            |
| A schedule that is over shows as spent                                                                                                                                               | New: nixie tells the assistant when a task's trigger can never fire again, an hour after its source goes. Built                                                                                                                                                                                           |
| Six kinds of message between tasks                                                                                                                                                   | Dropped by the owner. Only whether a message needs an answer had an effect                                                                                                                                                                                                                                |
| A report with required, typed fields                                                                                                                                                 | Dropped by the owner. The brief can ask for them                                                                                                                                                                                                                                                          |
| Restart an ended task, and a switch for "close when it reports"                                                                                                                      | Dropped by the owner. A new task does the first, and `ongoing` says the second                                                                                                                                                                                                                            |
| Starts a task with one tool, defines a scheduled one with another, and answers with an ID, a name and a note                                                                         | Changed: `tasks.create` makes every task, and answers with its ID, its tools, its first time and the rules it needs. The brief reads to the task as your words. Whoever sends a task a message hears whether it woke the task. Built                                                                      |
| A task sends its report with a tool                                                                                                                                                  | Changed: its final answer is its report. Built                                                                                                                                                                                                                                                            |
| Names a task by its ID alone when it says the task reached its limit, because a model wrote the name                                                                                 | Changed: the notice gives the name, as a report does, and the built-in prompts of the conversation and of each task say that a message from a task is never your own words. Built                                                                                                                         |

## In code

```ts
// The assistant, in the conversation.
await act('tasks.create', {
  name: 'Tile prices',
  brief: 'Compare the price of slate tiles with last time. Tell me when one drops by a tenth.',
  ongoing: true,
  when: { on: 'time.repeats', match: { schedule } },
  model: 'careful', // a name from the task models you chose
  skills: ['shopping'],
  report: 'next-turn', // 'wake' | 'next-turn' | 'none'
  limits: { turns: 20, dollars: 0.5, uses: { web_search: 5 } },
});
// → { kind: 'created', taskID: 'tsk_4k2p', isRepeat: true, firstAtMs, tools: [...], rules: null, recent: [] }
```

The words of a report in `tasks.list` are `field.outsideText()`, because a task can repeat what it
read outside.

The tools tell the assistant: "The conversation is your own main thread, and a task reports back to
it. A report ends a one-off task run. It doesn't end an ongoing task, and your next message goes on
with it."

`recent` lists what the task's trigger just missed, such as a mail of 5 minutes ago. The task hears
none of it, so the assistant can put it in the brief. These operations are open, and the others stay
as they are:

```ts
'tasks.change': { taskID; when?: When | null; limits?; report? } // null takes the trigger away
'tasks.undo-change': { taskID; base: number } // yours only; refuses once changed again
'tasks.list': {} // each task with a trigger shows its triggerID, which time.skip and time.postpone take
'tasks.read': { taskID } // the whole brief, the trigger, the next time and what it waits for
'tasks.runs': { taskID?; outcome?; sinceMs?; cursor? } // newest first, with the times that went by
'tasks.interrupt': { taskID } // your own client only
'tasks.message': { to; text; wake?; asks?: true; answers?: MessageShortID } // the conversation
'tasks.post': { to; text; wake?; zone?; answers?: MessageShortID } // your own client only
'tasks.send': { to; text; wake?; asks?: true; answers?: MessageShortID } // a task
```

You pause a task with `kernel.pause({ only: { type: 'tasks.task', id } })`. A start adds an effect
to its impact when it gives the task something that needs your yes, so the distribution can list the
effect in `alwaysAsk`: `tasks.give-own-note` for the assistant's own notes, and
`tasks.use-guarded-model` for a model that you marked to ask first.

### What the distribution wires

```ts
export interface CreateTasksOptions {
  // …existing options. priceAnswer stays

  // The thread that starts tasks and hears from them. It replaces the constant 'conversation'.
  readonly tellsThreadID: string;

  // null asks about the model that tasks use when none is named.
  readonly listModels: WiredReadPort<[], readonly TaskModel[]>; // models.listTaskModels
  readonly hasPrices: WiredReadPort<[taskModel: string | null], boolean>; // models.hasPrices
  readonly pickSkills: WiredReadPort<[names: readonly string[], by: ActionOrigin], SkillPick>;

  // Words what a new wait just missed, as the thread that set it would read it.
  readonly wordRecent: WiredReadPort<[recent: Recent, threadID: string], string | null>;

  // The times of a wait that came late or went by: time.readPassed, from createTime.
  readonly readPassed: WiredReadPort<[{ waitID: string; sinceMs: number }], readonly PassedTime[]>;
}

type TaskModel = { name: string; about: string; asksFirst: boolean; isPriced: boolean };
type SkillPick = { kind: 'found'; uses: UseLimit } | { kind: 'refused'; reason: string };
type PassedTime = {
  dueAtMs: number;
  cameAtMs: number | null;
  missed: number;
  reason: PassReason | null;
};

// The agent's option.
readModel: async (wired, { feature, threadID, inTurn }) => {
  const taskModel = feature === 'tasks' ? await tasks.readTaskModel(wired, threadID) : null;
  const role = feature === 'tasks' ? 'task' : 'conversation';
  const found = await models.readModel(
    wired,
    taskModel === null ? { role, inTurn } : { taskModel, inTurn },
  );

  return found.kind === 'ready' ? found : { kind: 'model', provider: found.provider, text: found.text };
},
```

### Setting the trigger, and opening a task run

```ts
const set = await kit.uses.waits.set(tx.wired, {
  key: taskID,
  when: input.when,
  cause: tx.action.cause,
  onlyUses: tx.action.onlyUses, // a task never hears of an account its starter can't use
  operations,
  copies: [task],
}); // refused → the start is refused, with the same path and reason

await parts.work.begin(tx.wired, threadID, {
  run: { type: 'tasks.run', id: runID },
  operations,
  onlyUses, // the starter's limits, and the picked skills
  maxActions: { 'web.search': 5 }, // from limits.uses, by operation
});
```

The call past `maxActions` returns `over-limit`, and the task run goes on. A task run also stays
open while `countWaits` on its thread is above 0, or while a card or an ask of its own is open. The
task's own trigger isn't one of those waits, because `onFired` picks its thread.

### Asking and waiting

Tasks keeps the wait for an answer itself, from messages.

- A task asks with `tasks.send`, and the conversation with `tasks.message`. The model sees both as
  `tasks_message`. A message with `asks` writes `tasks.asked` in the same commit.
- A turn that finishes with an open ask leaves its task run open, so the thread rests and holds no
  slot.
- A message with `answers` closes the ask and wakes the thread that asked.
- When the asked task ends or is stopped, tasks closes the ask and tells the thread that asked. When
  the asking task ends, its ask closes and nobody is told.
- `tasks.asked` copies the message and both tasks. A forget of any of them takes the ask, and a
  worker with `wakesOn: { forgets: true }` closes it. The worker then wakes the thread that asked,
  unless that thread's task was forgotten.
- An answer past the wake limit arrives without a wake. The page then says that the task waits.
- The assistant's prompt shows an ask as a question with its short ID, and says to answer it with
  `tasks_message`.

### Stored data

| Event                             | Clear                                               | Sealed                                  |
| --------------------------------- | --------------------------------------------------- | --------------------------------------- |
| `tasks.created`, extended         | the model's name, `skills`, `report`, `limits.uses` | name, brief                             |
| `tasks.changed`                   | version, the fields that changed                    | the trigger's match, before and after   |
| `tasks.asked`, `tasks.ask-closed` | message ID, who was asked, why it closed            | none: the message holds the words       |
| `tasks.run-ended`, extended       | outcome, turns, dollars, limit reached              | report, failure in the provider's words |

Every new field is optional, so an older store still opens.

### The page

The page reads `tasks.read`, the thread's record and `kernel.activity({ about: task })`. A box sends
`tasks.post`, so the task reads the words as yours. A held task run offers `tasks.raise-limits`
beside what it has used.

- The files page asks every module's `describeFile` and shows each line. This one names the task
  whose thread the file is in. Its `describeForget` lists the briefs and reports that quote what you
  forget.
- The question before a stop reads `kernel.activity({ about, state: 'open' })`. It says which sends
  the stop cancels, and which run to their end.
- A summary's line reads `compaction` of `agent.turns`: its cause, and its tokens before and after.
- An unsent message names its `operation`, `tasks.post`, and is `about` the task.

## Tasks to expect

| You ask for                                   | Kind                               | Starts                                  | Ends                              |
| --------------------------------------------- | ---------------------------------- | --------------------------------------- | --------------------------------- |
| Compare three kettles                         | one-off                            | now                                     | with its report                   |
| A summary each morning                        | one-off                            | `time.repeats`, a new task run each day | when you stop it                  |
| Pull the dates out of each mail from a school | one-off                            | `mail.arrived`, a new task run for each | when you stop it                  |
| Watch a parcel until it comes                 | ongoing                            | `time.repeats`                          | by itself, with a reason          |
| Plan the garden over a season                 | ongoing                            | your messages                           | when you or the assistant ends it |
| Follow a price from week to week              | ongoing, so it remembers last week | `time.repeats`                          | when you stop it                  |
| Tidy memory once you stop talking             | one-off                            | `conversation.quiet`                    | when you stop it                  |

## A weekly task, with everything in the middle

A task compares prices each Monday at 09:00, with a limit of 50 cents.

1. **A pause of the task.** On Monday the time comes, and `onFired` reads the hold with
   `tx.readCauseState`. It keeps `tasks.skipped` and opens no task run.
2. **A pause of all of nixie.** The time waits. You resume on Tuesday, less than half a week late,
   so it comes once and is marked late.
3. **A crash during a search.** The step runs again under the same keys. The search happened once,
   and counts once toward the 5.
4. **A model service that goes silent.** The agent ends the request. The service may have charged
   for it, and nobody knows how much, so the task holds and says so. A task with no dollar limit
   tries again. After too many tries its task run fails, and the assistant wakes and hears why,
   whatever `report` says.
5. **A model with no known price.** You choose another model for tasks. The next request would count
   nothing toward the 50 cents, so the task holds and says so.
6. **A forget of the task.** Its brief, transcript and reports go, and its trigger stops firing at
   once. The task ends, and an open ask of its own closes. You can still read the result of creating
   another task, though `tasks.create` opened this task to compare the names. When the other task
   has a `when`, nixie also opens this task to write the other task's card and its line in the
   activity. So when you forget this task, nixie closes that card if it still waits, and erases the
   words of the other task's line in the activity. If nixie asked you before it created the other
   task, it also erases the result of creating that task.
7. **The trigger goes.** After an hour with nobody to offer it, `onWaitBroken` tells the assistant
   once. The wait goes on by itself when the trigger is back.

## Core designs it uses

- [Threads and triggers](../core/threads-and-triggers.md): `waits.set`, `recent`, `countWaits` and
  `onWaitBroken`.
- [Thread steps](../core/thread-steps.md): `begin` with `maxActions`, and holds.
- [Times](../../architecture/times.md): how late a repeat may come, and why one went by.
- [The agent](../core/agent.md) and [model providers](../core/model-providers.md): the model of a
  thread, its price and its waits.
- [Scripts](../../architecture/scripts.md): the instruction gate, which covers regular tools on a
  task's thread too.
- [Rules](../core/rules.md): `alwaysAsk`, and the rules a task proposes.
- [The web client](../core/web-client.md): the module, `describeFile` and `describeForget`.

## Open choices

- **A task with a dollar limit whose model has no price.** It holds, because a limit that can't
  count is no limit.
- **Who sets the cap on one tool.** The assistant or you, when the task starts.
- **Whether a task may write the assistant's own notes.** Only one with a trigger, and you approve
  it.
- **A task whose stored limits are damaged.** Today it runs with no limit, and nothing tells you so.
  The aim is that the task waits, and tells you why.
