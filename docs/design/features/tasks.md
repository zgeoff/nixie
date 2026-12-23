# Tasks

A task is work the assistant hands to a thread of its own, with a brief, limits and its own set of
tools. It runs now, later, or each time a trigger fires, and its report comes back to the
conversation. You can watch it, talk to it, pause it or stop it from its page.

A **one-off** ends when its work does. With a repeating trigger, it starts fresh each time. An
**ongoing** task keeps one thread, so it remembers its earlier runs, and rests between them.

## Behaviours

| v1                                                                                                                                                                                   | v2                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start a task from a name and a brief, and read its report as a message                                                                                                               | Kept, built                                                                                                                                                    |
| Run a task once later, or on a schedule                                                                                                                                              | Changed: any trigger that a feature offers starts a task, time included. Built                                                                                 |
| Two running tasks can share a name                                                                                                                                                   | Changed: a name is unique among tasks that have not ended, because two tasks under one name did the same work twice. Built                                     |
| A task gets time and task tools unless the starter lists more, and no memory                                                                                                         | Changed: a task gets every tool a task may hold, and memory, unless the starter narrows it. The rules are the limit. Built                                     |
| A task never gets more tools, skills, memory or accounts than its starter holds                                                                                                      | Kept. Built for tools                                                                                                                                          |
| Choose the model, and refuse one that does not exist                                                                                                                                 | Kept, open                                                                                                                                                     |
| Choose which skills it may read                                                                                                                                                      | Kept, open                                                                                                                                                     |
| Leave out the persona or memory, such as for a cold read                                                                                                                             | Kept, built                                                                                                                                                    |
| A scheduled task may write the assistant's own notes, once you approve its definition. A task started from the conversation may not                                                  | Kept, open: name memory's own-note action in `actions`, on a task with a trigger. The start then asks you                                                      |
| The report wakes the assistant, waits for its next turn, or is not sent                                                                                                              | Kept, open. A task that starts now wakes it by default, and one on a trigger waits                                                                             |
| A task asks a question, which opens a wait even with no wake, except in a scheduled task. It goes on when the answer comes                                                           | Kept, open. Without a wait, the task run ends with the question and the answer finds no task                                                                   |
| A task and the conversation, or two tasks, wake each other only so many times in a row                                                                                               | Kept, built in threads                                                                                                                                         |
| A task asks you to approve an action, and its task run stays open for the answer                                                                                                     | Kept, built                                                                                                                                                    |
| Keep a task open for follow-up work, then close it                                                                                                                                   | Changed: an ongoing task does this, and `tasks.stop` closes it. Built                                                                                          |
| A task cannot close itself. The assistant or you can                                                                                                                                 | Changed: an ongoing task may end itself with a reason, so it does not spend money after its work is over. Built                                                |
| Limits on turns and dollars, with a default and a maximum. A start above the maximum is refused. A task at its limit pauses until you raise it, and a raise keeps what it has spent  | Kept, built as `tasks.limits`, `tasks.set-limits` and `tasks.raise-limits`. The page is open                                                                   |
| A report and a limit in one step: the report goes out, and the task still pauses                                                                                                     | Kept, open                                                                                                                                                     |
| A step that fails is tried again after a delay. After too many in a row, or at once when the model refuses the request, the task fails and the assistant hears the last error        | Kept. Built with the agent's retries, which also cover a model service that goes silent                                                                        |
| A task whose answer reports no usage counts it as free                                                                                                                               | Changed: a dollar-limited task holds there, because a limit that cannot count is no limit. Built                                                               |
| A job's definition file caps how often a task run may use one tool. A rejected call counts                                                                                           | Changed: the assistant or you set the cap with the task, because v2 has no definition files. Open                                                              |
| Change a schedule in place, and undo a change or a removal. Only you can undo                                                                                                        | Kept, open                                                                                                                                                     |
| A schedule fires at least 5 minutes apart, catches up on a missed time, and skips one while the task still runs                                                                      | Kept, built in time triggers                                                                                                                                   |
| List past task runs with the outcome, the report and why one failed                                                                                                                  | Kept, open                                                                                                                                                     |
| Read a task's whole brief, its next run and what it waits for                                                                                                                        | Kept, open                                                                                                                                                     |
| Each task has a page with its steps, a box to message it yourself, pause, resume, interrupt and stop. A stop cancels its queued actions, and the page lists them first               | Kept, open                                                                                                                                                     |
| A pause waits for the step that runs. A paused task skips its scheduled times, and a pause of all of nixie keeps them. Resuming one task lets it run through a pause of all of nixie | Kept, open                                                                                                                                                     |
| After a restart, nixie records the step that was cut off, and runs the times that came due                                                                                           | Kept, built                                                                                                                                                    |
| A task's accounts are fixed when it is defined, so an account you connect later never joins it                                                                                       | Kept, open, through the task run's limit on what it may use                                                                                                    |
| Forgetting a memory clears the transcript of each task that could have read it                                                                                                       | Changed: [forgetting is narrow](../../decisions/0072-forget-is-narrow.md), so it erases the results that opened the item. Built                                |
| Memories related to a new task come with its result                                                                                                                                  | Kept, open. [Memory](memory.md) adds them after the step                                                                                                       |
| A name has up to 80 characters and a brief up to 8,000                                                                                                                               | Changed: 120 and 20,000. Built                                                                                                                                 |
| An interrupted task goes on by itself                                                                                                                                                | Changed: it waits for the next message. Built                                                                                                                  |
| A job names the places its calls may reach, and a yes to the job covers them                                                                                                         | Changed: your [rules](rules.md) name the task and the place, so one page shows every grant. A weekly task that mails you asks each time until a rule covers it |
| A schedule that is over shows as spent                                                                                                                                               | New: nixie tells the assistant when a task's trigger can never fire again, an hour after its source goes. Built, but after a day                               |
| Six kinds of message between tasks                                                                                                                                                   | Dropped by the owner. Only whether a message needs an answer had an effect                                                                                     |
| A report with required, typed fields                                                                                                                                                 | Dropped by the owner. The brief can ask for them                                                                                                               |
| Restart an ended task, and a switch for "close when it reports"                                                                                                                      | Dropped by the owner. A new task does the first, and `ongoing` says the second                                                                                 |

## In code

```ts
// The assistant, in the conversation.
await act('tasks.create', {
  name: 'Tile prices',
  brief: 'Compare the price of slate tiles with last time. Tell me when one drops by a tenth.',
  ongoing: true,
  when: { on: 'time.repeats', match: { schedule } },
  model: 'small', // open: a name the models feature lists
  skills: ['shopping'], // open
  report: 'next-turn', // open: 'wake' | 'next-turn' | 'none'
  limits: { turns: 20, dollars: 0.5, uses: { web_search: 5 } }, // uses is open
}); // { kind: 'created', taskID: 'tsk4', isRepeat: true, firstAtMs, tools: [...], rules: null }
```

These operations are open. The others stay as they are.

```ts
'tasks.change': { taskID; when?: When | null; limits?; report? }  // null takes the trigger away
'tasks.undo-change': { taskID; base: number }                     // yours only; refuses once changed again
'tasks.read': { taskID }                                          // brief, trigger, next time, waits
'tasks.runs': { taskID?; outcome?; sinceMs?; cursor? }            // newest first
'tasks.interrupt': { taskID }                                     // your own client only
'tasks.message': { to; text; wake?; asks?: true; answers?: MessageShortID } // the conversation, or you
'tasks.send': { to; text; wake?; asks?: true; answers?: MessageShortID }    // a task
```

Pausing is the kernel's: `kernel.pause({ only: { type: 'tasks.task', id } })`.

### What the distribution wires

```ts
export interface CreateTasksOptions {
  // …existing options

  // The thread that starts tasks and hears from them. It replaces the constant 'conversation',
  // also in the input of tasks.send.
  readonly home: { readonly threadID: string };

  // Each returns why the choice is refused, in a sentence, or what the run is given.
  readonly pickModel: WiredReadPort<[name: string], ModelPick>;
  readonly pickSkills: WiredReadPort<[names: readonly string[], by: ActionOrigin], SkillPick>;
  readonly hasPrices: WiredReadPort<[profileID: string | null], boolean>; // CHANGED: takes a profile
}

type ModelPick = { kind: 'found'; profileID: string } | { kind: 'refused'; reason: string };
type SkillPick = { kind: 'found'; uses: UseLimit } | { kind: 'refused'; reason: string };
```

The distribution answers the agent's `readModel(wired, feature, threadID)` from the task's stored
profile.

```ts
readModel: async (wired, feature, threadID) => {
  const own = feature === 'tasks' ? await held.readTaskModel(wired, threadID) : null;

  return models.readProfileModel(wired, own ?? { role: 'tasks' }); // NEW
},
```

### Opening a task run

```ts
await parts.work.begin(tx.wired, threadID, {
  run: { type: 'tasks.run', id: runID },
  operations,
  onlyUses: skills === null ? [] : [{ type: 'skills.skill', in: skills }], // the pick's own limit
  maxActions: { 'web.search': 5 }, // NEW: the next one is refused, and a replayed one never counts
});
```

### Asking and waiting

Tasks keeps the wait itself. Threads needs no idea of an answer.

- A task asks with `tasks.send`, and the conversation with `tasks.message`. The model sees both as
  `tasks_message`. A message with `asks` writes `tasks.asked` with the message's ID and who was
  asked.
- A turn that finishes with an open ask leaves its task run open. `pickRunEnd` counts it beside the
  open questions, so the thread rests and holds no slot.
- A message with `answers` closes the ask and wakes the thread that asked.
- When the task that was asked ends, tasks closes the ask and tells the thread that asked.
- A stop, or a forget of either task, closes the ask. A restart changes nothing, because the ask is
  a row.
- An answer past the wake limit arrives without a wake. The page then says that the task waits.
- The assistant's prompt shows an ask as a question with its short ID, and says to answer it with
  `tasks_message`.

### Stored data

| Event                             | Clear                                          | Sealed                                  |
| --------------------------------- | ---------------------------------------------- | --------------------------------------- |
| `tasks.created`, extended         | `profileID`, `skills`, `report`, `limits.uses` | name, brief                             |
| `tasks.changed`                   | version, the fields that changed               | the trigger's match, before and after   |
| `tasks.asked`, `tasks.ask-closed` | message ID, who was asked, why it closed       | none: the message holds the words       |
| `tasks.run-ended`, extended       | outcome, turns, dollars, limit reached         | report, failure in the provider's words |

Every new field is optional, so an older store still opens.

### The page

The page reads `tasks.read`, the thread's record and `kernel.activity({ about: task })`. A box sends
`tasks.message` in your name, so the task reads the words as yours. A held task run offers
`tasks.raise-limits` beside what it has used.

## What it needs from the core

- **Threads:** a cap on how many times a task run may use one operation (`maxActions`).
- **Threads:** a wait that hears what came after an earlier time, for a task that waits for the
  reply to a message already sent. The trigger's source fills the gap.

  ```ts
  await parts.waits.set(tx.wired, { key: taskID, when, sinceMs: sentAtMs, cause, copies }); // NEW
  ```

- **Model providers:** a model chosen by profile or by role, with its price, for one thread.
- **Tool package:** the first-use check for skills, on a task's thread as on the conversation's.

## Open choices

- **A task with a dollar limit whose model has no price.** It holds, because a limit that can't
  count is no limit.
- **Who sets the cap on one tool.** The assistant or you, when the task starts.
- **Whether a task may write the assistant's own notes.** Only one with a trigger, and you approve
  it.
