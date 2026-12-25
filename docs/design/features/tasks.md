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
  actions: ['web', 'notebook.read'], // left out: every tool a task may use. One card asks for all

  // places: ['address sam@shop.example'], // NEW: where it may send without asking each time
  limits: { turns: 20, dollars: 0.5 },
});
// → { kind: 'created', taskID: 'tsk_4k2p', isRepeat: false, tools, firstAtMs, rules }
// rules says what the card asks you, which nixie opens by itself

await act('tasks.message', { to: 'tsk_4k2p', text: 'Look at blue slate too.' });
await act('tasks.change', { taskID, brief: 'Look at blue slate alone.' }); // NEW
await act('tasks.stop', { taskID });
```

[Details for the builder](#details-for-the-builder) has every call, the wiring and who may call
what.

## What changes from v1, and why

Where a line gives no reason from how v2 is built, the change was asked for.

- **A change names only what changes.** v1 replaces the whole definition.
- **There is one way to make a task.** `tasks.create` replaces v1's start and its definitions, so a
  one-off from a mail and a task each Monday are the same thing with a different `when`. A pause
  does what v1's off switch does.
- **Your one yes to a task that starts later, or more than once, stands for as long as the task
  does.** nixie asks you about its tools on one card as the task is made, as v1 does. Until you
  answer, the task works and asks about each action, as in v1. [Your one yes](#your-one-yes) has the
  rest.
- **The assistant can name the places that such a task sends to.** A mail to an address in `places`
  then goes without a question. In v1 a job lists its places in a definition file. v2 has no such
  files, because it keeps everything that you or the assistant make as events in the store.
- **A new brief or model keeps your yes.** In v1 it ends the yes, and a new card comes. A change
  that gives the task something your rules ask about, such as another tool, opens a card for that
  alone, and your earlier yes stands for the rest. The change applies at once, as in v1.
- **A new task gets every tool a task may use, unless the assistant narrows it.** That holds for one
  that starts now, later or more than once. In v1 the assistant names each tool, and a task that
  names none gets the clock alone. Your rules are the limit.
- **A task gets memory, unless the assistant leaves it out.** In v1 it gets none until the assistant
  asks for it. As in v1, the tools that read memory then join the task's list by themselves, and one
  that writes joins only when the list names it.
- **A task with a list of tools can wait only for a time and for the triggers in that list.** To
  start on a mail or to wait for one partway, it names `mail.arrived` there. In v2 one tool sets
  every wait, so the name of the tool doesn't say what a task may wait for.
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
  skips it. A time that comes while a one-off only waits for something it set itself to wait for is
  skipped, as in v1. A mail, or anything else that starts it, goes to the waiting task run.
- **An interrupted task waits for the next message.** v1 goes on by itself.
- **The assistant may stop a task that works.** v1 leaves that to you, and the assistant can close
  one that rests.
- **Forgetting something erases the results that showed it to a task**, and the task goes on. v1
  clears the transcript of each task that could have read it. v2 records what each action read, so
  it knows which results to erase.

These are additions, which v1 lacks:

- Any trigger starts a task, such as a mail or a text. Tasks doesn't know what a mail or a time is,
  so a new trigger needs no change here. v1 knows schedules and a quiet conversation.
- An ongoing task may end itself, with a reason.
- You raise the limit of a task that is held at it on the task's page, and set the default and the
  most for turns and dollars on `/tasks`. v1 has a command on the host for the first and a setting
  for the second.
- nixie says when nothing can start a task any more, an hour after its trigger went away.

These differ from v1 because the core already works that way:

- You can forget a whole task. v1 forgets one message or one result at a time.
- A brief has up to 20,000 characters and a name up to 120. v1 stops at 8,000 and 80.
- A model with no price can do a task that has no dollar limit. v1 refuses it. A task with one holds
  when nixie can't tell what an answer cost.

Everything else stays as in v1. These are the parts to watch for:

- A one-off ends with its own work, also when a task that it started still works.
- A task that was given `tasks.stop` can stop any resting task that has no `when`, but not itself.

- When a card lapses, after 14 days, the task goes on and asks about each action.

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
- nixie asks you once, as the task is made, before a task on a trigger may write facts about the
  assistant itself in [Memory](memory.md). The [Notebook](notebook.md) needs no such yes. A task
  that was given its tools writes there under your rules.
- A message to a one-off between its starts waits, and its next start reads it.
- The list shows who waits on whom, and the late and skipped times of every task.
- Two threads may wake each other 20 times in a row. The setting `tasks_messaging_hop_limit` changes
  the number. After that a message arrives without waking.
- A task may start a task when whoever made it named that tool.
  [A task that starts a task](#a-task-that-starts-a-task) has its limits.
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
- **The report tool.** A one-off ends when its turn does, so the final answer is the report.
- **Reports with a shape.** The assistant reads the report, and a sentence in the brief asks for the
  fields it needs.

- **Definition files, with their step programs.** v2 keeps each task in the store, and a task works
  from its brief.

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

await act('kernel.pause', { only: { type: 'tasks.task', id: taskID } }); // and kernel.resume
await act('agent.interrupt', { threadID }); // ends the turn that works now
```

### The feature and its wiring

```ts
// modules/tasks
// createTasks returns
{
  feature,
  readTaskGrant, // rules: what a subject was given, or null when it is no open task
  readTaskName, // the agent: the name of a task's thread
  readTaskContext, // the agent: whether the task has the persona and memory
  needsPrice, // models: whether the task has a dollar limit, so its model needs a price
  readTaskModel, // NEW. models, through buildAgentModel: the model the task asked for, or null
  readTaskSkills, // NEW. skills: the names a task was given
  runType, // NEW. google: the type of a task run, so it can count those that missed an account
  readOwnNotesGrant, // NEW. memory: whether the task may write facts about the assistant itself
}
```

```ts
// The distribution
const tasked = createTasks({
  threadID: CONVERSATION_THREAD_ID, // NEW. The thread that hears reports, as reminders takes it
  listTools, renderSystem, listContextOperations, ownerName, isOwner,
  findPrice: models.findPrice,
  // Whether the task's own model has a price. NEW: the name. Today it asks about the usual one alone
  hasPrices: (wired, name) => models.hasPrices(wired, { taskModel: name }), // null: the usual one
  listTriggers, // NEW. The triggers that a task may wait for
  listModels: models.listTaskModels, // NEW here. Models has built it
  pickSkills: skilling.pickNamed, // NEW, the skills feature's: checks the names a task is given
  accounts: { types, list }, // NEW. Each type of account, and the accounts that are on
  readPassed: telling.readPassed, // NEW here. Time has built it: the times that went by
  toToolName, // NEW. The tool that runs an operation, for tasks.questions
  renderCompaction, // NEW here, from instructions: the words that ask for a summary
  otherWork: [{ label: 'Coding sessions', read: coding.readWork }], // NEW. Other work that the list shows
  wakeLimit: settings.tasks_messaging_hop_limit, // v1's setting, 20 by default
  slots: settings.tasks_runners, // v1's setting, 3 by default. How many tasks work at once
  rules: { offer /* NEW: ruling.offerGrant, below */, takeBack: ruling.takeBackGrant }, // or null
});

// Who may call what
'tasks.create': ['you', 'conversation', 'tasks', 'calls'], // NEW: 'tasks', for one that was given it by name, and 'calls' once calls are there
'tasks.change': ['you', 'conversation'], // NEW
'tasks.stop': ['you', 'conversation', 'tasks', 'host'], // NEW: 'tasks', in the same way, and 'host'
'tasks.list': ['you', 'conversation', 'reader', 'tasks'], // NEW: 'tasks'
'tasks.read': ['you', 'conversation', 'host'], // NEW. 'host', here and below, for its commands
'tasks.runs': ['you', 'conversation'], // NEW
'tasks.questions': ['you', 'conversation'],
'tasks.message': ['conversation'], // these three share the tool name tasks_message
'tasks.send': ['tasks'],
'tasks.post': ['you'],
'tasks.end': ['tasks'],
'tasks.raise-limits': ['you', 'host'], // NEW: 'host'
'tasks.limits': ['you'],
'tasks.set-limits': ['you'],
'tasks.forget': ['you'],

'tasks.notices': ['you'], // NEW
'tasks.undo': ['you'], // NEW


// The starter rule. What the task then does meets your rules by itself.
{ name: 'allow-tasks', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['tasks.create', 'tasks.change' /* NEW */, 'tasks.message', 'tasks.send', 'tasks.stop',
    'tasks.end', 'time.skip', 'time.postpone'] }

// NEW. A task that writes facts about the assistant itself
alwaysAsk: ['tasks.give-own-note'],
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
  skills?: string[]; // left out: none
  accounts?: string[]; // left out: each one that the starter may use now. [] is none
  places?: string[]; // where your yes lets its tools send or change something, as in a rule's form
  ownNotes?: true; // it may write facts about the assistant itself in Memory. Only with a when
  limits?: { turns?: number; dollars?: number };
}
// refuses, beside what it refuses now
{ kind: 'wider-than-starter'; actions: string[]; places: string[]; skills: string[]; accounts: string[] }
{ kind: 'starts-now-only' } // a task gave the task that it starts a when
{ kind: 'unknown-model'; models: { name: string; about: string }[] }
{ kind: 'unknown-skills'; unknown: string[]; skills: string[] }
{ kind: 'unknown-accounts'; unknown: string[]; accounts: string[] }
{ kind: 'own-notes-need-a-trigger' }
{ kind: 'limits-damaged' } // your stored limits can't be read

// tasks.change
{ taskID; brief?: string; when?: When | null; report?; model?: string | null;
  actions?: string[] | null; places?: string[]; skills?: string[]; accounts?: string[]; context?;
  ownNotes?: boolean;
  limits?: { turns?: number | null; dollars?: number | null } }
// → { kind: 'changed', firstAtMs: number | null, rules } // rules as tasks.create gives them
// refuses: not-found, ended, nothing-to-change, over-limit, wait-refused, limits-damaged, and an
// unknown model

// tasks.list, beside what it gives now. On each task:
{
  about: string | null; // the first line of its brief, 200 characters at most
  startsWhen: string | null; // the trigger in words
  startedBy: { taskID: string; name: string } | null; // the task that started it
  run: { runID; openedAtMs; startedBy; // as tasks.runs gives it
    limits: { turns: number | null; dollars: number | null }; // of this task run
    used: { turns: number; dollars: number } } | null; // the task run that is open
  waitsFor: { kind: 'card' | 'answer' | 'trigger'; what: string; sinceMs: number | null }[];
  waitedForBy: { taskID: string; name: string }[]; // the tasks that asked this one
  openActions: number; // how many of its actions are queued or begun
  lastActiveAtMs: number;
}
// and beside the tasks
{ otherWork: { label: string; rows: WorkRow[] }[] } // one for each reader that has not answered null

interface WorkRow { // NEW, in tasks
  subject: SubjectRef; // coding's session, as a codingID
  name: string;
  how: 'started' | 'joined'; // by nixie, or by somebody else and then followed
  state: string | null; // in words, such as 'Waiting for you'. null for a joined one
  waitsForYou: boolean; // these come first
  lastEventAtMs: number | null;
  href: string; // its own page
}

// tasks.read
{ taskID }
// → what tasks.list shows of it, and
{
  brief: string | null; // null once forgotten
  when: When | null;
  actions: string[] | null; // what it was given by name. null: all but the tools for tasks
  limits: { turns: number | null; dollars: number | null };
  reports: 'wake' | 'next-turn' | 'none'; // report is its last report, as in the list
  model: string | null;
  skills: string[];
  accounts: string[];
  places: string[];
  ownNotes: boolean;
  context: { persona: boolean; memory: boolean };
  threadID: string | null; // the thread that works now, or worked last
  passed: Passed[]; // the last 20 times that came late or went by, each with why

  // What a one-off between its starts was sent, oldest first. Its next start reads it.
  // text is marked as words from outside, as a report is
  // from another task, taskID names it
  unread: { messageID: string; from: 'user' | 'conversation' | 'task'; taskID: string | null;
    text: string | null; atMs: number }[];
}

// The readPassed of time gives PassedTime, a type of timers, without its key. The two new reasons are tasks' own.
type Passed = Omit<PassedTime, 'key' | 'reason'> & { reason: PassedTime['reason'] | 'held' | 'working' };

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
- The card of **`tasks.create`** shows the model, the limits, the skills and how it reports, when
  they were given.
- **`tasks.change`** keeps the task's ID and its thread, and what you leave out stays. A card for it
  shows each field before and after. [Your one yes](#your-one-yes) says which changes open one.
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
- An undo that brings back a stopped task opens its card again. Any other undo opens one when a
  change to the same settings would.
- **`accounts`** become the `onlyUses` of each task run. For a type that the task got no account of,
  the task run gets none. Two accounts with one name go by their IDs.
- **`ownNotes`** gives the effect `tasks.give-own-note`, which always asks. Without it, memory
  refuses a task's write to a fact about the assistant itself, also in a script and after a card.
  That refusal lands with whichever comes first, tasks or memory. Until both are in, memory refuses
  every task, so no build in between lets one through.
- A new brief and a new model apply from the next request of an ongoing task, and from the next
  start of a one-off. An ongoing task also gets the new brief as a message. New limits apply from
  the next task run. A new `when` replaces the wait in the same commit, and `null` takes it away.
- A one-off that isn't working and gets `when: null` would never start again, so `tasks.change`
  refuses that and names `tasks.stop`. A one-off that nothing starts again, such as one whose only
  time has come, ends with the work it does now. A change of anything but its `report` or its `when`
  is then refused as `no-next-start`.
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

A wait of a one-off can have no end too. A time of its schedule that comes meanwhile is skipped, as
in v1, and the task's page says so. You end such a wait with a message or a stop.

Something that happens, such as a mail, never ends a waiting task run, because it can be the very
thing that the run waits for. The run hears it and goes on, whatever the trigger's `whileRunning`
says. Without that, a task that starts when the conversation goes quiet would never start again
after a wait with no end. A task run with an open turn, card or ask still follows `whileRunning`.

A task run that waits holds no slot, and the task shows as waiting from the end of its turn until
the next turn opens. The agent service says whether a turn is open:

```ts
// NEW, in place of probeInterrupted, which answers only whether the last turn was interrupted
work.readTurnState(wired, threadID); // 'asking' | 'open' | 'over' | 'interrupted' | null
// 'asking': the turn is open, and a request to the model is out
```

What a task says as it starts to wait isn't its report. Until that task run ends, the list and the
task's page show the report of the task run before it. The thread on the task's page still shows
what the task said.

A task run that finishes at its limit reports first, and then holds. `pickRunEnd` calls it done
today. The assistant hears of the limit in a message of its own, because the report doesn't mention
it.

### Your one yes

```ts
// tasks.create, in its own commit. Rules keeps that a card is due, and says what it asks
// grant has the tools and, all NEW, the places and a line for each limit, skill and account
const subject = { type: 'tasks.task', id: taskID };
// cause is what led to the task, without the task run that made it, so the card outlives that run
const rules = await options.rules.offer(tx.wired, subject, grant, cause); // NEW, in place of readProposal
// → { changes, mayStillAsk, refused }, or null when your rules already allow all of it

// Rules' own worker opens the card, as it does for a rule that nixie suggests
await context.act('rules.grant', { subject }, { once: offerID, cause }); // CHANGED: from that worker alone
```

- nixie opens the card by itself, as v1 does. Today the assistant has to ask for it in a second
  call. Only rules' worker calls `rules.grant`, so one task never has two of these cards, and your
  yes is always to a card that you saw. Take it away from you and the assistant, who may both call
  it today, and take the line on `rules_grant` out of the tool's description. No card opens when a
  [rule of yours](rules.md#what-always-asks) allows everything that lets nixie do more. The task
  then gets its rules at once.
- This holds for each task with a `when`, a single time included, and for each ongoing task. Today
  `runsAgain` is false for a task with a single time, and rules then refuses it, so `readTaskGrant`
  has to give true for one with a `when`. A one-off with no `when` starts at once, so its first
  question comes while you are there.
- `actions: []` names no tools, so there is no card. Such a task still has the time and its
  messages. **What it covers.** Your yes covers the task's tools at its `places`, and what they do
  inside nixie, which means with no place to send to and no other party to contact.

- `places` can be left out. `address @known` names everybody whom you marked known, and
  `server garden` an outside server. A tool that sends somewhere that `places` leaves out follows
  your rules, so a mail to a stranger asks each time.
- A click or a form on a web page needs no place in the list, because a plain link never asks. The
  yes covers the clicks and forms at the sites in `places`. On any other site they follow your
  rules.
- The card says that a tool still asks when it reaches a place that isn't on the list, such as an
  invitation to a guest whom the list leaves out. The assistant reads the same in `rules`, so it can
  name the place with `tasks.change`.
- The yes holds the tools by name. When `actions` names an area, such as `web`, nixie writes down
  the tools that the area has then, and the task gets those. A tool that joins the area later
  reaches the task only through `tasks.change`.
- The yes never covers an action that lets nixie do more, or one on
  [the list of what always asks](rules.md). The rules that the card writes leave those out. Such an
  action asks when the task comes to it, and the task waits for your answer, as in v1. The card
  names each of these tools under "May still ask", so you can say no to the task, or have it made
  without them.
- The card also names the tools that your rules refuse. A rule that refuses places alone isn't named
  beside each tool. When it refuses one of the task's places, such as one that you blocked, or every
  place of a kind, such as every site, the card says so once.
- A task with `ownNotes` has two cards. You answer the first before the task is made, and the second
  is this one.

**Until you answer,** the task starts and works as it would with no card, and asks about each action
that your rules ask about. Your yes counts from the next action, in a task run that is open too.

**When the card lapses, or you say no,** the task goes on in the same way. nixie opens another card
only after a change that needs one.

**Your yes lasts until the task ends.** A new brief, time or model keeps it. So does a change that
only takes something away.

**Every change applies at once.** nixie opens a card when the task may now do something that your
rules ask about and your earlier yes doesn't cover, such as use another tool or send to another
place. The card shows only what is added.

- Until you answer, the task asks about what was added, and your earlier yes stands for the rest. A
  no leaves it so.
- A change that comes while a card is open closes that card. nixie opens one that covers both.
- Work that is under way keeps the tools and the places that it started with, and the rules for
  them. When a change takes one of these away, its rules go once that task run has ended.
- The worker reads your rules again as it opens a card. A task that came over from v1 gets no card
  for what it had there. What its rules don't cover asks, as in v1.

### A task that starts a task

```ts
// In a task that was given tasks.create by name
await act('tasks.create', { name: 'Blue slate', brief: '…', actions: ['web.search'] });
```

- Only a list with `tasks.create` in it, written out in full, gives it. A task with no list doesn't
  have it, and `tasks` alone doesn't give it. `tasks.stop` works in the same way.
- The new task gets no tool, place, skill, account, memory or persona that its starter lacks. When
  it names no tools, it gets its starter's, without `tasks.create` and `tasks.stop`. Its own limits
  stay under the most that you set. A dollar limit holds one task alone, so a task and those that it
  starts can together spend more than the starter's limit, as in v1.
- It starts at once, or rests until a message when it is `ongoing`. It takes no `when`, because in
  v1 only the conversation makes a schedule. So it can't write facts about the assistant itself in
  Memory either.
- It waits its turn when as many tasks work as nixie allows at once, as any start does. The setting
  `tasks_runners` holds that number, 3 by default. v1 has it, with another for tasks that start now,
  and v2 has one kind of task.
- Your yes to the starter doesn't cover the new task, as in v1. The new task asks about each action
  that your rules ask about, and an ongoing one gets a card of its own. Its cause names its own task
  and never the starter, so a rule for the starter or a pause of it leaves the new task alone.
- Its report goes to its starter. However it ends, the starter hears it: with a report, with no
  words, failed or stopped. When the starter has ended, the report stays on the new task's page. A
  stop of the starter leaves the new task working.
- A one-off that needs what the new task finds asks it with `asks`, which keeps the starter's own
  task run open until the answer.
- Nothing limits how deep this goes or how many a task may start. The limit on how many tasks work
  at once holds for all of them together, and `/tasks` shows who started each one.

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
3. The report of a task that the asker started counts as its next message.
4. When the one asked ends for good before it answers, the ask closes, and the task that asked hears
   why and wakes. A one-off ends so with its task run, and any task when it fails or is stopped.
   This also holds for a start that failed.

- An ongoing task that ends its turn without a message can still answer later, so the ask stays
  open.
- When every question of an ask was forgotten, the ask closes as in step 4.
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
| a task holds at a limit                  | always                                      |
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
});
```

- The skills and the model stay as the task has them. A skill or a tool that is gone by the next
  start is left out, and the task is told which.
- What the starter gains later doesn't reach the task.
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

### The pages

- **`/tasks`** opens with the button that pauses all of nixie. Below are the conversation, the tasks
  that work, a region for each reader in `otherWork`, and the tasks that are held or wait for their
  next time. The page draws each region from its rows, as [coding](coding.md#the-page) says for
  "Coding sessions". The app's web entry adds a module that holds only the watch on those rows'
  events, so they change on the open page. You can filter by state, and clear the filter.
- Each task shows its state, its last activity, two lines of its brief, the trigger in words, its
  next time, how late this start came, whom it waits for, who waits for it, which task started it,
  and how many of its actions are open. Its buttons are there too.
- **`/tasks/ended`** lists past task runs: the task, how it ended, its turns and dollars, when, and
  the time that started it. Above them are the times that came late or were skipped, for every task,
  with why.
- **`/tasks/$taskID`** shows the same facts with the whole brief, then the task's thread, drawn as
  the conversation is, with its steps and what it used. The conversation's line for a message links
  here, through the `describeThread` of the tasks web module. So does a message of tasks itself,
  such as one that a task holds at its limit, because tasks delivers it with `about`. A message box
  sends `tasks.post`.
- **One task run by itself.** A one-off has a new thread for each start, and the page shows the
  newest. The link of a message names its thread, as `/tasks/$taskID?thread=…`, and the page then
  shows that one, at that message. It says which start you are reading, with a link to the newest.
  Each line of `/tasks/ended` links there too. When the transcript of that start was cleaned up, the
  page shows its report from `tasks.runs`.
- The page asks `threads.read` for you, the assistant and others, so what another task said shows as
  soon as it arrives, read or not. A message between two tasks has a type of its own, `tasks.told`,
  with `hasWords`, because the read leaves out a type without it. The brief shows there too, as a
  message from nixie.
- What a one-off was sent between its starts is in no thread yet. The page lists it from `unread`,
  above the message box, under "Waiting for its next start".
- Its buttons pause, resume, interrupt and stop. After a pause, the page says "Pause requested"
  while a request to the model is out, which `readTurnState` tells it, or while an action that has
  begun still runs. After that it says "Paused". Change opens a form for every field of
  `tasks.change`.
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
- The pages, the card and the notices show a trigger in words.
  [What the core gains](#what-the-core-gains) has the call. A trigger with no words of its own shows
  its description.
- **After a restore**, the module lists above every page the tasks that were in the middle of
  something, from `threads.read-restored`, which is built. Each links to its page, and says whether
  a step was open and how many actions wait for an outcome. The list goes when you resume nixie.

### When something happens in the middle

- **nixie restarts during a step.** The step runs again under the same keys, so a search that
  happened isn't sent again.
- **The model service goes silent.** The agent ends the request and tries again. After too many
  tries the task run fails, and the assistant hears why.
- **You remove the task's model.** The task waits, and its page says which name is gone. It goes on
  once you bring the name back, or once the assistant gives it another model with `tasks.change`. A
  task run that waits for a model takes the new one at once.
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
messages.deliver(wired, threadID, name, { …, about: taskThreadID }); // the thread it tells of, for the link

fired.dueAtMs; // when the start was due, or null, so the page can give that time

// The agent
work.readTurnState(wired, threadID); // 'asking' | 'open' | 'over' | 'interrupted' | null
```

- `dueAtMs` gives the time that a start was due, also when it came on time. `readPassed` keeps only
  the times that came late or went by.
- `readTurnState` takes the place of `probeInterrupted`, which only tasks calls.
- The kernel doesn't change.

## How it's built

Built: every operation without `NEW`, triggers, limits, the rules card, reports, the 20 wakes, the
cleanup of old transcripts and a list page with a stop button. The steps left:

1. Fix `tasks.raise-limits`, and stop on damaged limits.
2. Take `threadID` as an option, replace `family`, and move `pickTaskTools` out of the app into this
   package.
3. Keep a task run open for the waits it set itself, and add `asks`.
4. Tell each start when the last one was.
5. Let `tasks.create` take any trigger that a task may wait for among its tools. Add the tools that
   read memory to the list of each task that has memory.
6. Add `report`, `skills`, `accounts`, `ownNotes` and `model` to `tasks.create`, and hold a task run
   that reports at its limit. Put memory's refusal of facts about the assistant itself in the same
   change, unless memory brought it already. Let rules open the card, and let a task start a task.
7. Add `tasks.change`, `tasks.read` and `tasks.runs`, with the new columns, and keep a message for a
   one-off's next start.
8. Add `tasks.notices` and `tasks.undo`, and the line in the conversation.
9. Build the three pages, with the region for other work, then the limits on `/tasks`.
10. Add the list of tasks to check after a restore.
11. Pass `renderCompaction` on.
12. Let the [import from v1](import-from-v1.md) carry a task's skills, accounts, model, `ownNotes`
    and how it reports, each through its field of `tasks.create`. A task that you keep open, or that
    only a message wakes, comes over as an ongoing task with no `when`. It arrives resting, and your
    first message starts it.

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

- A task asks an ongoing one, which answers with a message. The first one gets it, and goes on. A
  one-off that ends without an answer wakes the task that asked.
- The assistant makes a weekly task and calls nothing else. One card comes, you say yes, and two
  starts ask you nothing.
- The assistant makes a weekly task that mails somebody and names no address. After your yes, each
  mail still asks. With the address, the card shows it, and two starts send with no question.
- The time of a weekly task comes before you answer its card. The task starts, and asks about each
  action. You say yes, and the next action asks nothing.
- A card for a task lapses. The task goes on and asks as it goes, and no new card opens.
- The assistant gives a task another tool after your yes. A card comes for that tool alone. You say
  no. The next start asks about the new tool and nothing else. A new brief brings no card.
- A task with `garden.dig` and the place `server garden` digs with no question after your yes.
- A tool joins an area after you said yes to a task with that area. The task doesn't get it.
- A task that your yes covers starts another one. The new task asks about its own actions, and an
  ongoing one gets a card.
- A task that was given `tasks.create` starts another, asks it a question, and reports the answer.
  One that wasn't given it can't start one.
- A task without `ownNotes` tries to write a fact about the assistant, and is refused.
- A task asks the conversation, waits, and goes on with the answer.
- You message, pause, resume and stop a task from its page, after reading what the stop cancels.
- A task reaches its limit on turns, and you raise it from the page.
- A one-off waits for something by itself, and goes on when it comes.
- A one-off waits for something that never comes. The next time of its schedule is skipped, and the
  ended page says why.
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
