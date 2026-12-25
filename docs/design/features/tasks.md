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
  when: { on: 'time.repeats', match: { schedule } }, // any trigger
  actions: ['web', 'notebook.read'], // left out: every tool that a task may use
  limits: { turns: 20, dollars: 0.5 },
});
// → { kind: 'created', taskID: 'tsk_4k2p', isRepeat: false, tools, firstAtMs, rules }

await act('tasks.message', { to: 'tsk_4k2p', text: 'Look at blue slate too.' });
await act('tasks.change', { taskID, brief: 'Look at blue slate alone.' }); // NEW
await act('tasks.stop', { taskID });
```

[Details for the builder](#details-for-the-builder) has every call, the wiring and who may call
what.

## What changes from v1, and why

- **A change names only what changes.** v1 replaces the whole definition.
- **There is one way to make a task.** `tasks.create` replaces v1's start and its definitions, so a
  one-off from a mail and a task each Monday are the same thing with a different `when`. A pause
  does what v1's off switch does.
- **A task gets every tool a task may use, and memory, unless the assistant narrows it.** In v1 the
  assistant names each tool. Your rules are the limit. Whether a task with no list of skills gets
  every skill too is a choice on [the skills page](skills.md), and this page is written for yes.
- **A repeating task that names no tools asks as it goes.** v1 asks once at the start. That is
  choice 2 below.
- **A task can't start a task.** v1 allows it when the starter names the tool. That is choice 3
  below.
- **A task with a dollar limit holds when nixie can't count.** That is choice 1 below.
- **A task with a list of tools can wait only for a time and for the triggers in that list.** To
  start on a mail or to wait for one partway, it names `mail.arrived` there.
- **Undoing the stop of an ongoing task gives it a new thread.** An ended thread never opens again.
  The task comes back with its ID, its brief and its times, and you lose what it remembered from its
  work.
- **A name is unique among the tasks that haven't ended.** The same name and brief again starts no
  second task. The same name with another brief is refused.
- **A message has no kinds.** v1 has six. Only a question changes what nixie does, so `asks` is all
  that is left of them.
- **A task that asks waits for the next message from whoever it asked.** v1 matches a reply to the
  question by an ID.
- **A time that comes while the task works waits, then is checked against the schedule again.** v1
  skips it. When a one-off no longer works and only waits for something it set itself to wait for,
  the next time of its schedule ends that wait. The task reports first, and then starts fresh. A
  mail, or anything else that starts it, goes to the waiting task run.
- **An interrupted task waits for the next message.** v1 goes on by itself.
- **The assistant may stop a task that works.** v1 leaves that to you, and the assistant can close
  one that rests.
- **A task may read more: a brief of 20,000 characters and a name of 120.** v1 stops at 8,000
  and 80.
- **Forgetting something erases the results that showed it to a task**, and the task goes on. v1
  clears the transcript of each task that could have read it.

These are additions, which v1 lacks:

- Any trigger starts a task, such as a mail or a text. Tasks doesn't know what a mail or a time is,
  so a new trigger needs no change here. v1 knows schedules and a quiet conversation.
- An ongoing task may end itself, with a reason.
- The assistant or you cap how often a task run uses one tool as you make the task. v1 reads the cap
  from a definition file.
- You can filter the ended page by task and by outcome.
- nixie says when nothing can start a task any more, an hour after its trigger went away.

Everything else stays as in v1. These are the parts to watch for:

- A pause waits for the step that runs. A paused task skips its times, and a pause of all of nixie
  keeps them. A task you resume by itself works through a pause of the rest, its times included.
- A stop cancels what is queued, and what has begun runs to its end. A result that comes after the
  task ended goes to the conversation.
- A task on a trigger reports at the assistant's next turn, and one that starts now wakes it. The
  assistant can choose otherwise. [The table](#what-the-assistant-hears) has what always wakes it.
- A line in the conversation says what the assistant scheduled, changed or removed, with the next
  time and an Undo that only you have.
- A new task keeps to the accounts of that moment. One that you connect later joins only through a
  change of the task.
- nixie asks you once, as the task is made, before a task on a trigger may write the assistant's own
  notes.
- A message to a one-off between its starts waits, and its next start reads it.
- The list shows who waits on whom, and the late and skipped times of every task.
- Two threads may wake each other 20 times in a row. After that a message arrives without waking.
- A task gets no tool, skill or account that its starter lacks.
- Each start on a trigger tells the task when the start before it was, so "since last time" in a
  brief has a time to go by.
- A message to or from a task is one line in the conversation, which opens the task's page at that
  message.
- Coding sessions have a region of their own among the tasks.
- A step that a restart cuts off is recorded, and the times that came due meanwhile still count.

### What shouldn't come along

- **Restart, and the switch that closes a task when it finishes.** A one-off ends by itself and an
  ongoing task stays, so there is nothing to switch. Create a task again to restart it.
- **The report tool.** The final answer is the report.
- **Reports with a shape.** The assistant reads the report, and a sentence in the brief asks for the
  fields it needs.
- **The list of places in a definition file.** A rule for the task names the places it may reach, so
  every grant is on one page.
- **Step programs in a definition file.** A task works from its brief.

## Choices only you can make

1. **Should a task with a dollar limit hold when nixie can't tell what a request cost?** My pick is
   yes, and it says so. That covers a model with no price and a request that ends without saying
   what it used. The other way is simpler, and the limit then misses those requests.
2. **How do you give a repeating task your one yes at the start?** My pick is that the assistant
   names the tools of a task that repeats, so you get one card. When it names none, the result of
   `tasks.create` tells it that naming them would let you answer once, and the task still works. It
   then asks in the middle of its work, once for each action that your rules ask about, and "Always"
   on that card covers every task and the conversation. The way that always gives you one yes is a
   card that lists every tool your rules would ask about, and that list can be long. v1 asks once,
   as the task is made.
3. **May a task start another task?** My pick is no, because a task can ask the conversation to
   start one, and tasks that start tasks can multiply with nobody watching. v1 allows it when
   whoever starts the task names that tool.

## Details for the builder

### Every call

```ts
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
await act('tasks.read-unwoken', { messageIDs }); // NEW. → { unwoken }, those that woke no reader
await act('kernel.pause', { only: { type: 'tasks.task', id: taskID } }); // and kernel.resume
await act('agent.interrupt', { threadID }); // ends the turn that works now
```

### The feature and its wiring

```ts
// modules/tasks
// createTasks returns
{
  feature,
  readTaskGrant, // rules: the task that a card of rules is for
  readTaskName, // the agent: the name of a task's thread
  readTaskContext, // the agent: whether the task has the persona and memory
  needsPrice, // models: whether the task run counts dollars
  readTaskModel, // NEW. models, through buildAgentModel: the model the task asked for, or null
  readTaskSkills, // NEW. skills: the names a task was given, or 'all' that are switched on
  readOwnNotesGrant, // NEW. memory: whether the task may write the assistant's own notes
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
  listTriggers, // NEW. The triggers that a task may wait for
  listModels: models.listTaskModels, // NEW here. Models has built it
  pickSkills: skilling.pickNamed, // NEW, the skills feature's: checks the names a task is given
  accounts: { types, list }, // NEW. Each type of account, and the accounts that are on
  readPassed: telling.readPassed, // NEW here. Time has built it: the times that went by
  toToolName, // NEW. The tool that runs an operation, for tasks.questions
  renderCompaction, // NEW here, from instructions: the words that ask for a summary
  otherWork: [coding.readWork], // NEW. Other work that the list shows, such as coding sessions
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
'tasks.read-unwoken': ['you'], // NEW

// The starter rule. What the task then does meets your rules by itself.
{ name: 'allow-tasks', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['tasks.create', 'tasks.change' /* NEW */, 'tasks.message', 'tasks.send', 'tasks.stop',
    'tasks.end', 'time.skip', 'time.postpone'] }

// NEW. A model that you marked to ask first, and a task that writes the assistant's own notes
alwaysAsk: ['tasks.use-guarded-model', 'tasks.give-own-note'],
```

Tasks hands `renderCompaction` on to `agent.modelThreads.use`, which takes it today.
[Rules](rules.md) has the whole list of what always asks.

### Operations

What isn't listed here is built, and stays as it is.

```ts
// tasks.create, beside what it takes now
{
  report?: 'wake' | 'next-turn' | 'none'; // left out: 'next-turn' with a when, else 'wake'
  model?: string; // a name from the task models you chose
  skills?: string[]; // left out: every skill. [] is none
  accounts?: string[]; // left out: each one that the starter may use now. [] is none
  ownNotes?: true; // it may write the assistant's own notes. Only with a when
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

// tasks.list, beside what it gives now. On each task:
{
  about: string | null; // the first line of its brief, 200 characters at most
  startsWhen: string | null; // the trigger in words
  run: { runID; openedAtMs; startedBy; // as tasks.runs gives it
    limits: { turns: number | null; dollars: number | null }; // of this task run
    used: { turns: number; dollars: number } } | null; // the task run that is open
  waitsFor: { kind: 'card' | 'answer' | 'trigger'; what: string; sinceMs: number | null }[];
  waitedForBy: { taskID: string; name: string }[]; // the tasks that asked this one
  openActions: number; // how many of its actions are queued or begun
  lastActiveAtMs: number;
}
// and beside the tasks
{ otherWork: WorkRow[] } // the rows of each otherWork reader, which owns their shape

// tasks.read
{ taskID }
// → what tasks.list shows of it, and
{
  brief: string | null; // null once forgotten
  when: When | null;
  actions: string[] | null; // what it was given by name. null: all that a task may use
  limits: { turns: number | null; dollars: number | null; uses: Record<string, number> };
  reports: 'wake' | 'next-turn' | 'none'; // report is its last report, as in the list
  model: string | null;
  skills: string[] | null; // null: every skill
  accounts: string[];
  ownNotes: boolean;
  context: { persona: boolean; memory: boolean };
  threadID: string | null; // the thread that works now, or worked last
  passed: Passed[]; // the last 20 times that came late or went by, each with why

  // What a one-off between its starts was sent, oldest first. Its next start reads it.
  // text is marked as words from outside, as a report is
  unread: { messageID: string; from: string; text: string | null; atMs: number }[];
}

// PassedTime is what readPassed gives. The two new reasons are tasks' own.
type Passed = Omit<PassedTime, 'reason'> & { reason: PassedTime['reason'] | 'held' | 'working' };

// tasks.runs
{ taskID?; outcome?: 'done' | 'failed' | 'stopped'; since?: Time; cursor?: string }
// or { runID } for one, with its whole report. → 50 on a page
{ runs: { runID; taskID; name; threadID; outcome; failure; turns; dollars;
    report: string | null; isReportCut: boolean; // the first line, 200 characters at most
    openedAtMs; endedAtMs;
    startedBy: { on: string; dueAtMs: number | null; isLate: boolean } | null }[];
  passed: (Passed & { taskID; name })[]; // from since on, or the last 7 days
  cursor: string | null }

// tasks.notices → the assistant's changes, newest first
{ changeID; taskID; name; isOngoing; atMs; kind: 'scheduled' | 'changed' | 'removed';
  startsWhen: string | null; // the trigger in words
  nextAtMs: number | null; undo: 'available' | 'undone' | 'changed-since' }[]

// tasks.undo
{ changeID } // → { taskID, rules }
// refuses: not-found, changed-since, name-taken, version-forgotten, wait-refused
```

- The assistant finds the model names with [`models.list-for-tasks`](models.md), which the models
  feature owns. An unknown model is still refused with the names and what each is for, and an
  unknown skill with the skills.
- **`actions`** takes the name of each trigger that a task may wait for, beside the tools. Today it
  takes only the trigger in `when`. A name that fits nothing is refused with the tools and the
  triggers. To wait partway, a task needs `triggers_set` in its list too.
- With no `when`, a one-off starts at once. An ongoing task rests until its first message, which is
  built.
- `tasks.read` and `tasks.runs` change nothing. `tasks.change` changes data, reaches nothing outside
  nixie and widens no access. Its impact says `undoable: false`, because an undo brings back the
  settings, and not what the task did meanwhile.
- **`tasks.create`** gives the effect `tasks.use-guarded-model` for a model that asks first, and its
  card names the model. So does `tasks.change`. The card also shows the limits, the skills and how
  it reports, when they were given.
- **`tasks.change`** keeps the task's ID and its thread, and what you leave out stays. Its card
  shows each field before and after. New tools or accounts take back the rules that you allowed for
  the task, and the result offers a new card. Any other change keeps them.
- **`tasks.notices`** has the assistant's changes to tasks on a trigger: each one it made, changed
  or stopped. The conversation shows each as a line, such as "Changed: Slate prices, each Monday at
  09:00 (next: 4 January)", with Undo. The tasks web module draws them through `useTimelineNotes`,
  which takes a `threadID` (NEW, the web client's), so they show in the conversation alone.
- **`tasks.undo`** takes only the latest change of a task. It stops a new task, puts back what a
  change replaced, and brings back a task that the assistant stopped, under its own ID. That task
  starts with its next time.
- An ongoing task that comes back opens a new thread under its own ID, with its brief. The old
  transcript goes as after any stop. The Undo of a stop says first that the task starts without what
  it remembered.
- An undo that brings back a task, or other tools or accounts, takes back the rules that you allowed
  for the task, and its result has the new ones, for the page to offer on a card.
- **`accounts`** become the `onlyUses` of each task run. For a type that the task got no account of,
  the task run gets none. Two accounts with one name go by their IDs.
- **`ownNotes`** gives the effect `tasks.give-own-note`, which always asks. Without it, memory
  refuses a task's write to a note about the assistant.
- A new brief and a new model apply from the next request of an ongoing task, and from the next
  start of a one-off. An ongoing task also gets the new brief as a message. New limits apply from
  the next task run. A new `when` replaces the wait in the same commit, and `null` takes it away.
- A one-off that isn't working and gets `when: null` would never start again, so `tasks.change`
  refuses that and names `tasks.stop`. A one-off that nothing starts again, such as one whose only
  time has come, ends with the work it does now. A change of anything but its `report`, its `when`
  or a model that is gone is then refused as `no-next-start`.
- When the only time of an ongoing task has come, a change of its tools doesn't set the wait again,
  and an undo that would bring that time back leaves it without one.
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
- **`passed`** joins what `readPassed` gives for each wait the task has had with the starts that
  tasks itself let go, because the task was held or still worked. Time counts those as fired. The
  time of such a start is when the trigger came.
- **`tasks.raise-limits`** checks only the limits you give. Today, lowering your maximum for dollars
  also blocks a raise of the turns.

### The end of a task run

A turn that finishes ends the task run, unless one of these holds:

- a card of its own is open;
- an ask of its own is open;
- a message that wakes it hasn't been read;
- the task is a one-off, and `countWaits` on its thread is above 0. That counts what the task set
  with `threads.wait`, and leaves out the trigger that starts the task. Today a one-off ends here,
  and its wait is lost.

An ongoing task keeps its thread, so what it set itself to wait for wakes its next task run. Its
task run ends and reports, because a wait can have no end, and a task run that stayed open for it
would never report and would miss each start.

A wait of a one-off can have no end too. When the next time of its schedule finds a task run that
waits for nothing else, tasks ends that run with its waits, sends its report and starts clean. A
task run with an open card or ask goes on, and the start waits for it.

Something that happens, such as a mail, never ends a waiting task run, because it can be the very
thing that the run waits for. The run hears it and goes on, whatever the trigger's `whileRunning`
says. Without that, a task that starts when the conversation goes quiet would never start again
after a wait with no end. A task run with an open turn, card or ask still follows `whileRunning`.

A task run that waits holds no slot, and the task shows as waiting from the end of its turn until
the next turn opens. The agent service says whether a turn is open:

```ts
// NEW, in place of probeInterrupted, which answers only whether the last turn was interrupted
work.readTurnState(wired, threadID); // 'open' | 'over' | 'interrupted' | null

// NEW. Whether a step is under way, or a request to the model is out. A pause lets it end first
work.isStepping(wired, threadID);
```

What a task says as it starts to wait isn't its report. Until that task run ends, the list and the
task's page show the report of the task run before it. The thread on the task's page still shows
what the task said.

A task run that finishes at its limit reports first, and then holds. `pickRunEnd` calls it done
today. The assistant hears of the limit in a message of its own, because the report doesn't mention
it.

### What a start tells the task

Each start on a trigger gives the task, after the brief, the time that the start before it opened
and its own, to read from the first up to the second. The first start gets the time that the task
was made. The times come from `tasks_runs.opened_at_ms`. A start that tasks let go doesn't count, so
what happened meanwhile isn't missed. Today a one-off starts with its brief and the present time
alone.

### Asking

1. `tasks.send` with `asks` keeps who was asked, on the task run.
2. The next message from the one asked closes the ask and wakes the task. So does any message from
   you. When the message isn't the answer, the task can ask again.
3. When the task run that was asked ends well with the ask still open, its last words are the
   answer. The task that asked gets them as a message and wakes, and the ask closes as answered.
   This holds for a one-off and an ongoing task alike.
4. When that task run ends with no words, fails or is stopped, or its task is forgotten, the ask
   closes, and the task that asked hears why and wakes.

- Last words answer only a question that the task run has read. One that arrived without waking it,
  past the limit on waking in a row, stays open until a task run reads it. The next start of a
  one-off would never hear it, so there the ask closes as in step 4. Tasks keeps the key of each
  question with its ask, and asks threads which were read when the task run ends. One that was read
  is enough.
- When every question of an ask was forgotten, the ask closes as in step 4.
- The answer reads as words from outside, as a report does. Last words that weren't meant as an
  answer can reach the task that asked, and it can ask again.
- A task run that waits for something itself hasn't ended, so its asks stay open.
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

When the only time of a task passes while you have it paused, nothing can start it any more. A
one-off then ends as skipped, and an ongoing task rests. The assistant hears it of both, and of a
one-off it hears that it has to create the task again.

### What a task run may use

```ts
await parts.work.begin(tx.wired, threadID, {
  run: { type: 'tasks.run', id: runID },
  operations,
  onlyUses, // NEW here. What the starter was held to, and the task's accounts
  maxActions: { 'web.search': 5 }, // NEW here. From limits.uses, by operation
});
```

- A call past its cap comes back as `over-limit`, and the task run goes on. A call that a rule
  denied or that failed takes no place, and a call that you declined on a card takes one.
- The caps, the skills and the model stay as the task has them. A skill or a tool that is gone by
  the next start is left out, and the task is told which. The cap on a tool that is away stays, and
  holds once the tool is back.
- What the starter gains later doesn't reach the task, with one exception: a task with no list of
  skills follows your switches, so a skill that you turn on later reaches it.
- Skills keeps a task to its list, through `readTaskSkills`. The list holds names, so the task can
  still read a skill that the assistant writes again under the same name.

### Stored data

| Event                       | Clear                                            | Sealed                        |
| --------------------------- | ------------------------------------------------ | ----------------------------- |
| `tasks.created`             | all that the task was given                      | the name, the brief, `when`   |
| `tasks.changed`             | which fields, and all that the task has now      | the same, as they are now     |
| `tasks.asked`               | the task run, and the ID of whoever was asked    |                               |
| `tasks.ask-closed`          | the same, and why: answered, you wrote, or ended |                               |
| `tasks.run-ended`, extended | outcome, turns, dollars                          | the last error, for a failure |

- `tasks.created` and `tasks.changed` each hold the whole of what the task has from then on, so an
  undo reads the one event before the change. `tasks_tasks` keeps it as one JSON column, with the ID
  of the event that holds the words. `tasks_runs` keeps what the task had as each run opened,
  because a one-off works by that to its end.
- `tasks_runs` gains `opened_at_ms`, `ended_at_ms`, `last_active_at_ms`, what started the run and
  `failure_event_id`.
- The new migration builds both tables again, and reads no older shape of an event.
- `tasks.message-kept` has the task and the sender in the clear, and seals the words. `tasks_kept`
  has a row for each until a start reads it.
- `tasks.undone` names the change, and `tasks_changes` has a row for each change: its task, who made
  it, and the event before it.
- `tasks_skipped` has a row for each `tasks.skipped` event, with its time and reason. Nothing reads
  that event today. `tasks_waits` keeps the ID of each wait a task has had, so its late times still
  show after the wait is replaced or ends.
- When a message between tasks doesn't wake its reader, `tasks.message-unwoken` holds the ID of the
  delivered message alone, in the same transaction. `tasks_unwoken` has a row for each, which goes
  when a forget takes the message. A thread's own record of a message doesn't say whether it woke
  anyone, so the page asks `tasks.read-unwoken` for the messages that it shows.
- `tasks.model-taken` names the model that the task run of a one-off took once its own was gone, or
  null for the usual one.
- `tasks_asks` has a row for each open ask: the task run, whoever was asked, and since when.
- The name, the brief and a report's words stay in sealed events, and the tables keep only their
  event IDs.

### The pages

- **`/tasks`** opens with the button that pauses all of nixie. Below are the conversation, the tasks
  that work, the region "Coding sessions" that [coding](coding.md) draws, and the tasks that are
  held or wait for their next time. You can filter by state, and clear the filter.
- Each task shows its state, its last activity, two lines of its brief, the trigger in words, its
  next time, how late this start came, whom it waits for, who waits for it, and how many of its
  actions are open. Its buttons are there too.
- **`/tasks/ended`** lists past task runs: the task, how it ended, its turns and dollars, when, and
  the time that started it. Two filters pick a task and an outcome. Above them are the times that
  came late or were skipped, for every task, with why.
- **`/tasks/$taskID`** shows the same facts with the whole brief, then the task's thread, drawn as
  the conversation is, with its steps and what it used. The conversation's line for a message links
  here, through the `describeThread` of the tasks web module. A message box sends `tasks.post`. A
  message between tasks says when it didn't wake its reader.
- The page asks `threads.read` for you, the assistant and others, so what another task said shows as
  soon as it arrives, read or not. A message between two tasks has a type of its own, `tasks.told`,
  with `hasWords`, because the read leaves out a type without it. The brief shows there too, as a
  message from nixie.
- What a one-off was sent between its starts is in no thread yet. The page lists it from `unread`,
  above the message box, with "Waiting for its next start".
- Its buttons pause, resume, interrupt, stop and forget. After a pause during a step, the page says
  "Pause requested" until the step ends, which `work.isStepping` tells it. Change opens a form for
  every field of `tasks.change`.
- The page splits its open actions into queued and begun with
  `kernel.activity({ about, state: 'open' })`. Before a stop, it lists what the stop cancels and
  what runs to its end.
- A task at a limit shows what it used, with a field for the new limit.
- `/tasks` also has the default and the most for turns and dollars, because the web client has no
  settings page. Empty is no limit, which is how nixie starts.
- `describeTaskFile` links to the task's page in place of the list. A forget of the task names what
  goes, through `describeForget`: its brief, its transcripts and its reports.
- A task's page draws the [working line](./activity.md) beside its spinner while the task works,
  with `useWorkingLine(threadID)`. In an app with no working line, it draws the spinner alone.
- The pages, the card and the notices show a trigger in words, through the trigger's optional
  `formatMatch: (match, zone) => string` (NEW, the threads service's). A trigger without it shows
  its description.
- **After a restore**, the module lists above every page the tasks that were in the middle of
  something, from `threads.read-restored`, which is built. Each links to its page, and says whether
  a step was open and how many actions wait for an outcome. The list goes when you resume nixie. It
  stands below the warning of [Backups](backups.md), which has the rest of a restore.

### When something happens in the middle

- **nixie restarts during a step.** The step runs again under the same keys, so a search that
  happened isn't sent again, and counts once toward its cap.
- **The model service goes silent.** The agent ends the request and tries again. A task with a
  dollar limit holds, because the request may have cost something. After too many tries the task run
  fails, and the assistant hears why.
- **You remove the task's model.** The task waits, and says which name is gone. It goes on once the
  name is back or you give the task another model. The waiting task run takes that model at once, in
  a one-off too, because it could otherwise block each later start. The task run of a one-off then
  keeps that model, so the next change of model waits for the next start, as any other does. No
  other change reaches a one-off that works.
- **Your stored limits can't be read.** `tasks.create`, `tasks.change` and `tasks.raise-limits` are
  refused. A start from a trigger opens held, as at a limit, and says why. It goes on as soon as you
  set the limits, so no start is lost.
- **You forget a task.** It stops first. Its brief, transcripts and reports go, its trigger fires no
  more, and its asks close.
- **The same create comes twice**, from a replayed script or a second try. With no `when`, it is
  refused with the ID of the first task. With one, the wait is set again and the task is returned.
- **A one-off that started without a trigger gets a message after its report.** The refusal says
  that the task has ended. The assistant asks for more work by creating a task, and makes it ongoing
  when more will follow.

### What the core gains

```ts
// Threads
formatMatch?: (match, zone) => string; // on a trigger: "every Monday at 09:00", for a card or a page
waits.describe(wired, when); // those words for one wait, or null when nothing offers the trigger
messages.readDelivered(wired, threadID, keys); // 'unread' is new, beside 'present' and 'forgotten'
fired.dueAtMs; // when the start was due, or null, so the page can say how late it came
work.isStepping(wired, threadID); // a step is under way. The agent's own call below asks it

// The agent
work.isStepping(wired, threadID); // that, or a request to the model is out: "Pause requested"
work.readTurnState(wired, threadID); // 'open' | 'over' | 'interrupted' | null
```

- Threads also takes a cap in `maxActions` on a tool that isn't there, and holds it once the tool is
  back. Today a task with such a cap can't start. Tasks checks the names itself.
- `readDelivered` answers `'unread'` until a step takes the message, so tasks can tell whether the
  one asked has read the question. A forgotten message still answers `'forgotten'`. Only tests call
  it today.
- `readTurnState` takes the place of `probeInterrupted`, which only tasks calls.
- The kernel doesn't change.

## How it's built

Built: every operation without `NEW`, triggers, limits, the rules card, reports, the 20 wakes, the
cleanup of old transcripts and a list page with a stop button. The steps left:

1. Fix `tasks.raise-limits`, stop on damaged limits, and remove the `unpriced` branch of
   `pickStartLimits`, which can never run.
2. Take `threadID` as an option, replace `family`, and move `pickTaskTools` out of the app into this
   package.
3. Keep a task run open for the waits it set itself, and add `asks`.
4. Tell each start when the last one was.
5. Let `tasks.create` take any trigger that a task may wait for among its tools.
6. Add `report`, `limits.uses`, `skills`, `accounts`, `ownNotes` and `model` to `tasks.create`, and
   hold a task run that reports at its limit.
7. Add `tasks.change`, `tasks.read` and `tasks.runs`, with the new columns, and keep a message for a
   one-off's next start.
8. Add `tasks.notices`, `tasks.undo` and `tasks.read-unwoken`, and the line in the conversation.
9. Build the three pages, with the region for other work, then the limits on `/tasks`.
10. Add the list of tasks to check after a restore.
11. Pass `renderCompaction` on.
12. Let the [import from v1](import-from-v1.md) carry a task's caps, skills, accounts, model, own
    notes and how it reports, each through its field of `tasks.create`. A task that you keep open,
    or that only a message wakes, comes over as an ongoing task with no `when`. It arrives resting,
    and your first message starts it.

These v1 tests on `main` hold behaviour to carry over:

- In `modules/tasks/src/task`: `start/plan-task-start`, `message/plan-task-message`,
  `collect-task-wait-sources`, `can-reply-wake`, `write-task-control`, `limit/plan-task-limit-raise`
  and `resume/pick-task-resume-action`.
- In `modules/tasks/src/run`: `pick-report-mode`, `build-tasks-runs-tool` and `read-run-since`.
- In `modules/definitions/src/runtime-task`: `read-definition-notices`, `write-task-version-restore`
  and `chat-tool/build-connection-pins.heavy`.
- In `apps/server/e2e`: `recover-task-control`, `recover-loop-task-report`, `recover-job-catch-up`
  and `runtime-job-skills`.
- In `apps/web/src`: `routes/tasks.$taskID.browser`, `routes/tasks.ended.browser`,
  `conversation/format-stop-preview` and `conversation/has-task-message`.

Extend the `feature-tasks` journeys of `bun verify`:

- A task asks an ongoing one, which answers in plain words and sends no message. The first one gets
  those words, and goes on.
- A task asks the conversation, waits, and goes on with the answer.
- You message, pause, resume and stop a task from its page, after reading what the stop cancels.
- A task reaches its limit on turns, and you raise it from the page.
- A one-off waits for something by itself, and goes on when it comes.
- A one-off waits for something that never comes. The next time of its schedule ends the wait, and
  you get the report of the first task run before the second begins.
- A one-off that starts on a mail waits for a mail that never comes. The next mail that would start
  it goes to the task run that waits, which goes on.
- An ongoing task waits for something that never comes. It still reports, and still starts at its
  next time.
- The assistant changes a schedule. The conversation shows the new next time, and Undo brings the
  old schedule back.
- You message a one-off between its starts, and its next start answers.
- The assistant stops an ongoing task. You undo it, and the task starts at its next time on a new
  thread.
- You pause a task past one of its times, and the ended page says that the time was skipped, and
  why.
