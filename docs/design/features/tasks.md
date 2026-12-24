# Tasks

A task is work that the assistant does apart from your conversation, from a brief it writes. It
starts now, at a time, or each time something happens, such as a mail arriving. Its report comes
back to the conversation.

A one-off starts fresh each time and ends when its work does. An ongoing task keeps one thread, so
it remembers what it did before. You can read a task, message it, pause it, change it or stop it
from its page.

## The whole feature in code

What is marked `NEW` isn't built. Tasks owns it, unless the comment names another feature.

```ts
// The assistant follows a price from week to week.
await act('tasks.create', {
  name: 'Slate prices',
  brief: 'Compare the price of slate tiles with last week. Say when one drops by a tenth.',
  ongoing: true, // left out: a fresh start each time
  when: { on: 'time.repeats', match: { schedule } }, // any trigger. Left out: it starts now
  actions: ['web', 'notebook.read'], // left out: every tool that a task may use
  context: { persona: false }, // left out: the persona and memory
  limits: { turns: 20, dollars: 0.5, uses: { web_search: 5 } }, // NEW: uses
  report: 'next-turn', // NEW. 'wake' | 'next-turn' | 'none'
  model: 'careful', // NEW. A name from the task models you chose
  skills: ['shopping'], // NEW. Left out: every skill
  accounts: ['gac_7mf2'], // NEW. Left out: each account that whoever starts the task may use now
});
// → { kind: 'created', taskID: 'tsk_4k2p', isRepeat: false, tools, firstAtMs, rules }

// The conversation, you and a task write with one tool, tasks_message.
await act('tasks.message', { to: 'tsk_4k2p', text: 'Look at blue slate too.' });
await act('tasks.send', { to: 'conversation', text: 'Which colour?', asks: true }); // NEW: asks
await act('tasks.end', { reason: 'The tiles are bought.' }); // an ongoing task ends itself

await act('tasks.change', { taskID, when: null, limits: { turns: 40 } }); // NEW
await act('tasks.stop', { taskID });

await act('tasks.list', { include: 'all' });
await act('tasks.read', { taskID }); // NEW. One task, with its whole brief
await act('tasks.runs', { taskID, outcome: 'failed' }); // NEW. Its past task runs, newest first
await act('tasks.questions', { by: 'tasks' }); // cards that wait for you

// Yours alone
await act('tasks.raise-limits', { taskID, dollars: 1 }); // a task run that is held at its limit
await act('tasks.set-limits', { default: { turns: 30 }, max: { dollars: 5 } });
await act('tasks.forget', { taskID });
await act('tasks.notices', { limit: 50 }); // NEW. The assistant's changes, for the conversation
await act('tasks.undo', { changeID }); // NEW
await act('kernel.pause', { only: { type: 'tasks.task', id: taskID } }); // and kernel.resume
await act('agent.interrupt', { threadID }); // ends the turn that works now
```

```ts
// modules/tasks
export function createTasks(options: CreateTasksOptions) {
  const kit = defineFeature<TasksTables>()({
    name: 'tasks',
    subjects: {
      task: { shortIDPrefix: 'tsk' },
      run: { shortIDPrefix: 'trn' },
      settings: { shortIDPrefix: 'tse' },
    },
    migrations: TASKS_MIGRATIONS,
    uses: {
      // each task works on a thread of its own
      work: agent.modelThreads.use({
        slots: options.slots ?? 2,
        renderSystem,
        onWoken,
        onReplied,
        onTurnEnded,
        onRequestEnded,
      }),
      messages: threads.messages.use(TASK_MESSAGE_TYPES), // the brief, reports and messages
      waits: threads.triggers.use({ onFired, onWaitBroken, mayStop }), // what starts a task
    },
  });
  // …operations and workers

  return {
    feature,
    readTaskGrant, // rules: the task that a card of rules is for
    readTaskName, // the agent: the name of a task's thread
    readTaskContext, // the agent: whether the task has the persona and memory
    needsPrice, // models: whether the task run counts dollars
    readTaskModel, // NEW. models, through buildAgentModel: the model the task asked for, or null
    readTaskSkills, // NEW. skills: the names a task was given, or 'all'
    readOwnNotesGrant, // NEW. memory: whether the task may write the assistant's own notes
  };
}
```

```ts
// The distribution
const tasked = createTasks({
  threadID: CONVERSATION_THREAD_ID, // NEW. The thread that hears reports, as reminders takes it
  listTools, renderSystem, listContextOperations, ownerName, isOwner,
  findPrice: models.findPrice,
  hasPrices: (wired, taskModel) => // NEW: taskModel
    models.hasPrices(wired, taskModel === null ? { role: 'task' } : { taskModel }),
  listModels: models.listTaskModels, // NEW here. Models has built it
  pickSkills: skilling.pickNamed, // NEW, the skills feature's: names → what a task run may use
  listAccounts, // NEW. The accounts that are on, from each feature that has some
  readPassed: telling.readPassed, // NEW here. Time has built it: the times that went by
  wakeLimit: 20,
  rules: { readProposal: ruling.readTaskProposal, takeBack: ruling.takeBackTask },
});

// Who may call what
'tasks.create': ['you', 'conversation'],
'tasks.change': ['you', 'conversation'], // NEW
'tasks.stop': ['you', 'conversation'],
'tasks.list': ['you', 'conversation', 'reader', 'tasks'], // NEW: 'tasks'
'tasks.read': ['you', 'conversation', 'reader'], // NEW
'tasks.runs': ['you', 'conversation', 'reader'], // NEW
'tasks.questions': ['you', 'conversation'],
'tasks.message': ['conversation'], // these three share the tool name tasks_message
'tasks.send': ['tasks'],
'tasks.post': ['you'],
'tasks.end': ['tasks'],
'tasks.raise-limits': ['you'],
'tasks.limits': ['you'],
'tasks.set-limits': ['you'],
'tasks.forget': ['you'],
'tasks.notices': ['you'], // NEW
'tasks.undo': ['you'], // NEW

// The starter rule. What the task then does meets your rules by itself.
{ name: 'allow-tasks', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['tasks.create', 'tasks.change' /* NEW */, 'tasks.message', 'tasks.send', 'tasks.stop',
    'tasks.end', 'time.skip', 'time.postpone'] }

// NEW. A model that you marked to ask first, and a task that writes the assistant's own notes
alwaysAsk: ['tasks.use-guarded-model', 'tasks.give-own-note'],
```

## What changes from v1, and why

- **Any trigger starts a task.** A task doesn't know what a mail or a time is, so a new trigger
  needs no change in tasks. v1 knows schedules and a quiet conversation.
- **A change names only what changes.** v1 replaces the whole definition, and what the assistant
  forgets to repeat is lost.
- **There is one way to make a task.** `tasks.create` replaces v1's start and its definitions, so a
  one-off from a mail and a task each Monday are the same thing with a different `when`. A pause
  does what v1's off switch does.
- **A task gets every tool a task may use, every skill and memory, unless the assistant narrows
  it.** In v1 the assistant often leaves out a tool that the work needs, and the work is wasted.
  Your rules are the limit.
- **A name is unique among the tasks that haven't ended.** The same name and brief again starts no
  second task. The same name with another brief is refused.
- **An ongoing task may end itself, with a reason.** It would otherwise go on spending after its
  work is over.
- **A message has no kinds.** v1 has six. Only a question changes what nixie does, so `asks` is all
  that is left of them.
- **A task that asks waits for the next message from whoever it asked.** v1 matches a reply to the
  question by an ID, which the assistant can get wrong.
- **A dollar limit waits when nixie can't count.** v1 counts a request with no known cost as free,
  so the limit never comes.
- **The assistant or you cap how often a task run uses one tool.** v1 reads the cap from a
  definition file, and there are none now.
- **A time that comes while the task works waits, then is checked against the schedule again.** v1
  skips it. A slow task now catches up when the time is still a good one.
- **An interrupted task waits for the next message.** v1 goes on by itself.
- **A task may read more: a brief of 20,000 characters and a name of 120.** v1 stops at 8,000
  and 80.
- **Forgetting something erases the results that showed it to a task**, and the task goes on. v1
  clears the transcript of each task that could have read it.
- **nixie says when nothing can start a task any more**, an hour after its trigger went away.

Everything else stays as in v1. These are the parts to watch for:

- A pause waits for the step that runs. A paused task skips its times, and a pause of all of nixie
  keeps them. A task you resume by itself works through a pause of the rest, its times included.
- A stop cancels what is queued, and what has begun runs to its end. A result that comes after the
  task ended goes to the conversation.
- A task on a trigger reports at the assistant's next turn, and one that starts now wakes it. The
  assistant can choose otherwise.
- A failure on a trigger wakes the assistant, however the task reports.
- A report at the limit goes out, the assistant hears of the limit too, and the task holds until you
  raise it.
- A line in the conversation says what the assistant scheduled, changed or removed, with the next
  time and an Undo that only you have.
- A new task keeps to the accounts of that moment. One that you connect later never joins it.
- A message to a one-off between its starts waits, and its next start reads it.
- The list shows who waits on whom, and the late and skipped times of every task.
- Two threads may wake each other 20 times in a row. After that a message arrives without waking.
- A task can't start a task, and gets no tool, skill or account that its starter lacks.
- A step that a restart cuts off is recorded, and the times that came due meanwhile still count.

### What shouldn't come along

- **Restart, and the switch that closes a task when it finishes.** A one-off ends by itself and an
  ongoing task stays, so there is nothing to switch. Create a task again to restart it.
- **The report tool.** A task that writes a message in place of a report leaves nobody sure whether
  it has finished. The final answer is the report.
- **Reports with a shape.** The assistant reads the report, and a sentence in the brief asks for the
  fields it needs.
- **The list of places in a definition file.** A rule for the task names the places it may reach, so
  every grant is on one page.
- **Step programs in a definition file.** v1 checks and stores one, and nothing starts it.

## Choices only you can make

1. **Should a task with a dollar limit hold when its model has no price, or when a request ends
   without saying what it used?** My pick is that it holds and says so. The other way is simpler,
   and the limit then misses what nixie couldn't count.
2. **Should nixie ask you before a task may write the assistant's own notes?** My pick is yes, once,
   when the task is made, and only for a task on a trigger, as in v1. The other way is that a task
   gets them with the rest of memory, and your rules decide.
3. **Should a task that starts again and again, with every tool, offer one card of rules when it is
   made?** My pick is no. A yes to every tool at once would go unread. nixie asks when the task
   first needs something, and "always" on that card allows the action for every task and the
   conversation too. A task whose tools are named gets one card at the start, for that task alone.

## Details for the builder

### Operations

What isn't listed here is built, and stays as it is.

```ts
// tasks.create, beside what it takes now
{
  report?: 'wake' | 'next-turn' | 'none'; // left out: 'next-turn' with a when, else 'wake'
  model?: string;
  skills?: string[]; // [] is none
  accounts?: string[]; // [] is none
  ownNotes?: true; // only with a when
  limits?: { turns?: number; dollars?: number; uses?: Record<string, number> }; // by tool name
}
// refuses, beside what it refuses now
{ kind: 'unknown-model'; models: { name: string; about: string }[] }
{ kind: 'unknown-skills'; unknown: string[]; skills: string[] }
{ kind: 'unknown-accounts'; unknown: string[]; accounts: string[] }
{ kind: 'own-notes-need-a-trigger' }
{ kind: 'unknown-uses'; unknown: string[] } // a cap on a tool that the task doesn't get
{ kind: 'limits-damaged' } // your stored limits can't be read

// tasks.change
{ taskID; brief?: string; when?: When | null; report?; model?: string | null;
  actions?: string[] | null; skills?: string[] | null; accounts?: string[]; context?;
  ownNotes?: boolean;
  limits?: { turns?: number | null; dollars?: number | null;
    uses?: Record<string, number> | null } }
// → { kind: 'changed', firstAtMs: number | null, rules } // rules as tasks.create gives them
// refuses: not-found, ended, nothing-to-change, over-limit, wait-refused, limits-damaged, and an
// unknown model or cap

// tasks.read
{ taskID }
// → what tasks.list shows of it, and
{
  brief: string | null; // null once forgotten
  when: When | null;
  triggerID: string | null; // what triggers_skip and triggers_postpone take
  waitsFor: { kind: 'card' | 'answer' | 'trigger'; what: string }[];
  waitedForBy: { taskID: string; name: string }[]; // the tasks that asked this one
  actions: { queued: number; begun: number };
  lastActiveAtMs: number;
  limits: { turns: number | null; dollars: number | null; uses: Record<string, number> };
  used: { turns: number; dollars: number } | null; // of the task run that is open
  report: 'wake' | 'next-turn' | 'none';
  model: string | null;
  skills: string[] | null; // null: every skill
  accounts: string[];
  ownNotes: boolean;
  context: { persona: boolean; memory: boolean };
  threadID: string | null; // the thread that works now, or worked last
  passed: PassedTime[]; // the last 20 times that came late or went by, each with why
}

// tasks.runs
{ taskID?; outcome?: 'done' | 'failed' | 'stopped'; since?: Time; cursor?: string }
// → 50 on a page
{ runs: { runID; taskID; name; threadID; outcome; report; failure; turns; dollars;
    openedAtMs; endedAtMs;
    startedBy: { on: string; dueAtMs: number | null; isLate: boolean } | null }[];
  passed: (PassedTime & { taskID; name })[]; // the last day's, for each task asked for
  cursor: string | null }

// tasks.notices → the assistant's changes, newest first
{ changeID; taskID; name; atMs; kind: 'scheduled' | 'changed' | 'removed' | 'undone';
  startsOn: string | null; // the trigger in words
  nextAtMs: number | null; undo: 'available' | 'undone' | 'changed-since' }[]

// tasks.undo
{ changeID } // refuses: not-found, changed-since, name-taken, version-forgotten, wait-refused
```

- An unknown model is refused with each name you chose and what it is for, which is how the
  assistant learns the names. The refusal of an unknown skill lists the skills the same way.
- `tasks.read` and `tasks.runs` change nothing. `tasks.change` changes data, reaches nothing outside
  nixie and widens no access. Its impact says `undoable: false`, because an undo brings back the
  settings, and not what the task did meanwhile.
- **`tasks.create`** gives the effect `tasks.use-guarded-model` for a model that asks first, and its
  card names the model. So does `tasks.change`. The card also shows the limits, the skills and how
  it reports, when they were given.
- **`tasks.change`** keeps the task's ID and its thread, and what you leave out stays. Its card
  shows each field before and after. New tools, skills or accounts take back the rules that you
  allowed for the task, and the result offers a new card. Any other change keeps them.
- **`tasks.notices`** has the assistant's changes to tasks on a trigger: each one it made, changed
  or stopped. The conversation shows each as a line, such as "Changed: Slate prices, each Monday at
  09:00 (next: 4 January)", with Undo.
- **`tasks.undo`** takes only the latest change of a task. It stops a new task, puts back what a
  change replaced, and brings back a task that the assistant stopped, under its own ID. That task
  starts with its next time, and its card of rules is offered again.
- **`accounts`** become the `onlyUses` of each task run. A task made with none named is held to
  those that are on as it is made. `tasks.change` lets a new account in.
- **`ownNotes`** gives the effect `tasks.give-own-note`. Without it, memory refuses a task's write
  to a note about the assistant.
- A new brief and a new model apply from the next request of an ongoing task, and from the next
  start of a one-off. An ongoing task also gets the new brief as a message. New limits apply from
  the next task run. A new `when` replaces the wait in the same commit, and `null` takes it away.
- A one-off that isn't working and gets `when: null` would never start again, so `tasks.change`
  refuses that and names `tasks.stop`.
- When `tasks.create` meets the same name and brief with other settings, its sentence now names
  `tasks.change`. Today it says to stop the task and create it again.
- **`tasks.message`, `tasks.send` and `tasks.post`** stay as built, except for a one-off between its
  starts. nixie refuses that message today. It now keeps the message, says in `note` that the next
  start reads it, and gives it to the task after the brief. Stopping the task drops it.
- Only `tasks.send` takes `asks`. A message with `asks` always wakes, so it refuses `wake: false`.
  It is refused as `resting` for a one-off between its starts, which could leave the asker waiting
  for days.
- **`tasks.list`** is new for a task, because a task can message another one and needs its ID. A
  task gets it as it gets any other tool. The list marks its reports as words from outside, and so
  do `tasks.read` and `tasks.runs`, because a task can repeat what it read.
- **`tasks.questions`** returns the name of the tool that each card is about, and filters by it. It
  replaces `family`, so the distribution no longer keeps a list of other features' operations for
  it.
- **`tasks.raise-limits`** checks only the limits you give. Today, lowering your maximum for dollars
  also blocks a raise of the turns.

### The end of a task run

A turn that finishes ends the task run, unless one of these holds:

- a card of its own is open;
- an ask of its own is open;
- a message that wakes it hasn't been read;
- `countWaits` on its thread is above 0. That counts what the task set with `threads.wait`, and
  leaves out the trigger that starts the task. Today a one-off ends here, and its wait is lost.

A task run that waits holds no slot.

A task run that finishes at its limit reports first, and then holds. `pickRunEnd` calls it done
today. The assistant hears of the limit in a message of its own, because the report doesn't mention
it.

### Asking

1. `tasks.send` with `asks` keeps who was asked, on the task run.
2. The next message from the one asked closes the ask and wakes the task. So does any message from
   you. When the message isn't the answer, the task can ask again.
3. When the task that was asked ends, is stopped or is forgotten, the ask closes, and the task that
   asked hears why and wakes.

- A task that asks the same one twice has one ask open. After asking two, it waits for both, and
  still wakes for each.
- Nothing ends a wait by time. The task shows as waiting, with whom it asked and since when, and a
  message from you or a stop ends it.
- An answer past the limit on waking in a row arrives, and the task doesn't wake. Its `problem` says
  so until your next message wakes it.

### What the assistant hears

| Message to the conversation              | Wakes it                                    |
| ---------------------------------------- | ------------------------------------------- |
| the report of a task run that ended well | as `report` says                            |
| a task run failed, with the last error   | on a trigger, always. Else as `report` says |
| a task holds at a limit, or has no price | always                                      |
| an ongoing task ended itself, with why   | always                                      |
| nothing can start the task any more      | always                                      |
| a task wrote or asked                    | unless `wake` is `false`                    |

With `report: 'none'`, the report is still in `tasks.runs` and on the task's page.

### What a task run may use

```ts
await parts.work.begin(tx.wired, threadID, {
  run: { type: 'tasks.run', id: runID },
  operations,
  onlyUses, // NEW here. What the starter was held to, and the skills that were picked
  maxActions: { 'web.search': 5 }, // NEW here. From limits.uses, by operation
});
```

- A call past its cap comes back as `over-limit`, and the task run goes on. A call that a rule
  denied or that failed takes no place, and a call that you declined on a card takes one.
- The caps, the skills and the model stay as the task has them. A skill or a tool that is gone by
  the next start is left out, and the task is told which.
- A task gets only what its starter could use as the task was made. What the starter gains later
  doesn't reach the task.

### Stored data

| Event                       | Clear                                               | Sealed                        |
| --------------------------- | --------------------------------------------------- | ----------------------------- |
| `tasks.created`, extended   | the model's name, `skills`, `report`, `limits.uses` | as now                        |
| `tasks.changed`             | which fields, the new limits, model and `report`    | the brief, and `when`'s match |
| `tasks.asked`               | the task run, and the ID of whoever was asked       |                               |
| `tasks.ask-closed`          | the same, and why: answered, you wrote, or ended    |                               |
| `tasks.run-ended`, extended | outcome, turns, dollars                             | the last error, for a failure |

- `tasks_tasks` gains `model`, `skills`, `report` and `limit_uses`. An older task has null in each,
  which means what leaving the field out means, except for `report`: an older task goes on waking.
- `tasks_runs` gains `opened_at_ms`, `ended_at_ms`, `limit_uses` and `failure_event_id`. The
  migration takes both times from the events.
- `tasks.message-kept` has the task and the sender in the clear, and seals the words. `tasks_kept`
  has a row for each until a start reads it.
- `tasks.undone` names the change, and `tasks_changes` has a row for each change: its task, who made
  it, and the event before it.
- `tasks_tasks` also gains `accounts` and `own_notes`. An older task is held to the accounts that
  are on when the store upgrades.
- `tasks_asks` has a row for each open ask: the task run, whoever was asked, and since when.
- The name, the brief and a report's words stay in sealed events, and the tables keep only their
  event IDs.

### The pages

- **`/tasks`** opens with the button that pauses all of nixie. Below are the conversation, the tasks
  that work, and those that are held or wait for their next time. You can filter by state, and clear
  the filter.
- Each task shows its state, its last activity, two lines of its brief, the trigger in words, its
  next time, how late this start came, whom it waits for, who waits for it, and how many actions are
  queued and begun. Its buttons are there too.
- **`/tasks/ended`** lists past task runs: the task, how it ended, its turns and dollars, when, and
  the time that started it. You can filter by task and by outcome. Above them are the times that
  came late or were skipped, for every task, with why.
- **`/tasks/$taskID`** shows the same facts with the whole brief, then the task's thread, drawn as
  the conversation is, with its steps and what it used. A message box sends `tasks.post`. A message
  between tasks says when it didn't wake its reader.
- Its buttons pause, resume, interrupt, stop and forget. After a pause during a step, the page says
  "Pause requested" until the step ends. Change opens a form for every field of `tasks.change`.
- Before a stop, the page reads `kernel.activity({ about, state: 'open' })`. It lists what the stop
  cancels, and what has begun and runs to its end.
- A task at a limit shows what it used, with a field for the new limit.
- The settings page has the default and the most for turns and dollars. Empty is no limit, which is
  how nixie starts.
- `describeTaskFile` links to the task's page in place of the list. A forget of the task names what
  goes, through `describeForget`: its brief, its transcripts and its reports.
- The pages, the card and the notices show a trigger in words. Today they show its name and its
  JSON. Each trigger needs a function that words its match, which is NEW in the threads service.

### When something happens in the middle

- **nixie restarts during a step.** The step runs again under the same keys, so a search that
  happened isn't sent again, and counts once toward its cap.
- **The model service goes silent.** The agent ends the request and tries again. A task with a
  dollar limit holds, because the request may have cost something. After too many tries the task run
  fails, and the assistant hears why.
- **You remove the task's model.** The task waits, and says which name is gone. It goes on once the
  name is back or the task has another model.
- **Your stored limits can't be read.** `tasks.create` is refused, and a start from a trigger fails
  and says why. Today a task then has no limit, and nothing says so. It works again once you set the
  limits.
- **You forget a task.** It stops first. Its brief, transcripts and reports go, its trigger fires no
  more, and its asks close.
- **The same create comes twice**, from a replayed script or a second try. With no `when`, it is
  refused with the ID of the first task. With one, the wait is set again and the task is returned.
- **A one-off that started without a trigger gets a message after its report.** The refusal says
  that the task has ended. The assistant asks for more work by creating a task, and makes it ongoing
  when more will follow.

## How it's built

Built: every operation without `NEW`, triggers, limits, the rules card, reports, the 20 wakes, the
cleanup of old transcripts and a list page with a stop button. The steps left:

1. Fix `tasks.raise-limits`, stop on damaged limits, and remove the `unpriced` branch of
   `pickStartLimits`, which can never run.
2. Take `threadID` as an option, replace `family`, and move `pickTaskTools` out of the app into this
   package.
3. Keep a task run open for the waits it set itself, and add `asks`.
4. Add `report`, `limits.uses`, `skills`, `accounts`, `ownNotes` and `model` to `tasks.create`, and
   hold a task run that reports at its limit.
5. Add `tasks.change`, `tasks.read` and `tasks.runs`, with the new columns, and keep a message for a
   one-off's next start.
6. Add `tasks.notices` and `tasks.undo`, and the line in the conversation.
7. Build the three pages, then the limits on the settings page.
8. Let the import from v1 carry a task's caps, skills, accounts, model and how it reports.

These v1 tests on `main` hold behaviour to carry over:

- `modules/tasks/src/task/start/plan-task-start.test.ts`,
  `modules/tasks/src/run/pick-report-mode.test.ts` and
  `modules/tasks/src/run/build-tasks-runs-tool.test.ts`
- `modules/tasks/src/task/message/plan-task-message.test.ts`,
  `modules/tasks/src/task/collect-task-wait-sources.test.ts` and
  `modules/tasks/src/task/can-reply-wake.test.ts`
- `modules/tasks/src/task/write-task-control.test.ts`,
  `modules/tasks/src/task/limit/plan-task-limit-raise.test.ts` and
  `modules/tasks/src/task/resume/pick-task-resume-action.test.ts`
- `apps/server/e2e/recover-task-control.test.ts`, `recover-loop-task-report.test.ts`,
  `recover-job-catch-up.test.ts` and `runtime-job-skills.test.ts` beside it
- `apps/web/src/routes/tasks.$taskID.browser.test.ts`, `tasks.ended.browser.test.ts` beside it, and
  `apps/web/src/conversation/format-stop-preview.test.ts`
- `modules/definitions/src/runtime-task/read-definition-notices.test.ts`,
  `modules/definitions/src/runtime-task/write-task-version-restore.test.ts` and
  `modules/definitions/src/runtime-task/chat-tool/build-connection-pins.heavy.test.ts`

Extend the `feature-tasks` journeys of `bun verify`:

- A task asks the conversation, waits, and goes on with the answer.
- You open a task's page, message it, pause it, resume it, and stop it after reading what the stop
  cancels.
- A task reaches its limit on turns, and you raise it from the page.
- A one-off waits for something by itself, and goes on when it comes.
- The assistant changes a schedule. The conversation shows the line with the new next time, and Undo
  brings the old schedule back.
- You message a one-off between its starts, and its next start answers.
