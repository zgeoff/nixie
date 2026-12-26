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

  // places: ['address sam@shop.example'], // where it may send without asking each time
});
// → { kind: 'created', taskID: 'tsk_4k2p', isRepeat: false, tools, firstAtMs, rules }
// rules says what the card asks you, which nixie opens by itself

await act('tasks.message', { to: 'tsk_4k2p', text: 'Look at blue slate too.' });
await act('tasks.change', { taskID, brief: 'Look at blue slate alone.' });
await act('tasks.stop', { taskID });
```

[Details for the builder](#details-for-the-builder) has every call, the wiring and who may call
what.

## What changes from v1, and why

Where a line gives no reason from how v2 is built, the change was asked for.

- **A task has no limit on its turns or its dollars.** v1 has both. Your model providers cap your
  spending, and a long chat with a task is normal use. nixie shows what each task run used.
- **A model with no price can do any task,** and its cost shows as unknown. v1 refuses it.
- **You set on `/tasks` how many times in a row threads may wake each other.** A change holds from
  the next message. In v1 it is a setting of the deployment.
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
- nixie says when nothing can start a task any more, an hour after its trigger went away.

These differ from v1 because the core already works that way:

- You can forget a whole task. v1 forgets one message or one result at a time.
- A brief has up to 20,000 characters and a name up to 120. v1 stops at 8,000 and 80.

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
- Threads may wake each other 20 times in a row, until you set another number. After that a message
  arrives without waking.
- A task may make 100 requests to its model in one turn, unless the deployment sets another number.
  The [agent](../core/agent.md) then ends the turn, and the task run fails.
- A task may start a task when whoever made it named that tool.
  [A task that starts a task](#a-task-that-starts-a-task) says what the new one may do.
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
await act('tasks.send', { to: 'conversation', text: 'Which colour?', asks: true });
await act('tasks.end', { reason: 'The tiles are bought.' }); // an ongoing task ends itself

await act('tasks.change', { taskID, when: null, report: 'wake' });
await act('tasks.stop', { taskID });

await act('tasks.list', { include: 'all' });
await act('tasks.read', { taskID }); // one task, with its whole brief
await act('tasks.runs', { taskID, outcome: 'failed' }); // its past task runs, newest first
await act('tasks.questions', { by: 'tasks' }); // cards that wait for you

// Yours alone
await act('tasks.read-wake-limit', {}); // → { times: 20, isDamaged: false }
await act('tasks.set-wake-limit', { times: 30 }); // how often in a row threads may wake each other
await act('tasks.forget', { taskID });

await act('tasks.notices', { limit: 50 }); // the assistant's changes, for the conversation
await act('tasks.undo', { changeID });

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
  readWakeLimit, // threads: how many times in a row threads may wake each other. NEW: coding too
  readTaskModel, // models, through buildAgentModel: the model the task asked for, or null
  readTaskSkills, // skills: the names a task was given
  runType, // google: the type of a task run, so it can count those that missed an account
  readOwnNotesGrant, // memory: whether the task may write facts about the assistant itself
}
```

```ts
// The distribution
const tasked = createTasks({
  threadID: CONVERSATION_THREAD_ID, // the thread that hears reports, as reminders takes it
  listTools, renderSystem, listContextOperations, ownerName, isOwner,
  findPrice: models.findPrice, // what a request cost, or null when nixie can't tell
  listTriggers, // the triggers that a task may wait for
  listModels: models.listTaskModels,
  pickSkills: skilling.pickNamed, // the skills feature's: checks the names a task is given
  // NEW, from each feature with accounts. Each type of account, and the accounts that are on
  accounts: { types, list },
  readPassed: telling.readPassed, // time's: the times that went by
  toToolName, // the tool that runs an operation, for tasks.questions
  renderCompaction, // from instructions: the words that ask for a summary
  otherWork: [{ label: 'Coding sessions', read: coding.readWork }], // NEW, from coding. Other work that the list shows
  slots: settings.tasks_runners, // v1's setting, 3 by default. How many tasks work at once
  rules: { offer /* ruling.offerGrant, below */, takeBack: ruling.takeBackGrant }, // or null
});

threads.create({ /* … */ wakeLimit: { times: tasked.readWakeLimit, tells: CONVERSATION_THREAD_ID } });

// Who may call what
'tasks.create': ['you', 'conversation', 'tasks', 'calls'], // 'tasks', for one that was given it by name
'tasks.change': ['you', 'conversation'],
'tasks.stop': ['you', 'conversation', 'tasks', 'host'], // 'tasks', in the same way
'tasks.list': ['you', 'conversation', 'tasks', 'calls', 'reader'],
'tasks.read': ['you', 'conversation', 'host'], // 'host', here and below, for its commands
'tasks.runs': ['you', 'conversation'],
'tasks.questions': ['you', 'conversation'],
'tasks.message': ['conversation', 'calls'], // these three share the tool name tasks_message
'tasks.send': ['tasks'],
'tasks.post': ['you'],
'tasks.end': ['tasks'],
'tasks.read-wake-limit': ['you'],
'tasks.set-wake-limit': ['you'],
'tasks.forget': ['you'],

'tasks.notices': ['you'],
'tasks.undo': ['you'],


// The starter rule. What the task then does meets your rules by itself.
{ name: 'allow-tasks', ruling: 'allow', impact: { destinations: 'none' },
  effects: ['tasks.create', 'tasks.change', 'tasks.message', 'tasks.send', 'tasks.stop',
    'tasks.end', 'time.skip', 'time.postpone'] }

// A task that writes facts about the assistant itself
alwaysAsk: ['tasks.give-own-note'],
```

Tasks hands `renderCompaction` on to `agent.modelThreads.use`, which takes it today.
[Rules](rules.md) has the whole list of what always asks.

### Operations

```ts
// tasks.create, beside the name, the brief, when, ongoing, actions and context
{
  report?: 'wake' | 'next-turn' | 'none'; // left out: 'next-turn' with a when, else 'wake'
  model?: string; // a name from the task models you chose
  skills?: string[]; // left out: none
  accounts?: string[]; // left out: each one that the starter may use now. [] is none
  places?: string[]; // where your yes lets its tools send or change something, as in a rule's form
  ownNotes?: true; // it may write facts about the assistant itself in Memory. Only with a when
}
// some of its refusals
{ kind: 'wider-than-starter'; actions: string[]; places: string[]; skills: string[]; accounts: string[] }
{ kind: 'starts-now-only' } // a task gave the task that it starts a when
{ kind: 'unknown-model'; models: { name: string; about: string }[] }
{ kind: 'unknown-skills'; unknown: string[]; skills: string[] }
{ kind: 'unknown-accounts'; unknown: string[]; accounts: string[] }
{ kind: 'own-notes-need-a-trigger' }

// tasks.change
{ taskID; brief?: string; when?: When | null; report?; model?: string | null;
  actions?: string[] | null; places?: string[]; skills?: string[]; accounts?: string[]; context?;
  ownNotes?: boolean }
// → { kind: 'changed', firstAtMs: number | null, rules } // rules as tasks.create gives them
// refuses: not-found, ended, nothing-to-change, wait-refused, and an unknown model

// tasks.list. On each task, beside its ID, name, state, next time and last report:
{
  about: string | null; // the first line of its brief, 200 characters at most
  startsWhen: string | null; // the trigger in words
  startedBy: { taskID: string; name: string } | null; // the task that started it
  run: { runID; openedAtMs; startedBy; // as tasks.runs gives it
    used: { turns: number;
      dollars: number | null; // null when a request had no known price and the rest cost nothing
      unpriced: number } } | null; // how many had no known price. null: no task run is open
  waitsFor: { kind: 'card' | 'answer' | 'trigger'; what: string; sinceMs: number | null }[];
  waitedForBy: { taskID: string; name: string }[]; // the tasks that asked this one
  openActions: number; // how many of its actions are queued or begun
  lastActiveAtMs: number;
}
// and beside the tasks
{ otherWork: { label: string; rows: WorkRow[] }[] } // one for each reader that has not answered null

interface WorkRow {
  subject: SubjectRef; // coding's session, as a codingID
  name: string;
  how: 'started' | 'joined'; // by nixie, or by somebody else and then followed
  // let-go: nixie stopped following it, and it may still run
  // unsure: nixie never learned whether it started
  standing: 'open' | 'let-go' | 'ended' | 'unsure';
  state: string | null; // in words, such as 'Waiting for you'. null for one nixie joined or let go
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
{ runs: { runID; taskID; name; threadID; outcome; failure;
    turns; dollars; unpriced; // as in tasks.list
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

// tasks.read-wake-limit
{} // → { times: number, isDamaged: boolean } // isDamaged: what you set can't be read

// tasks.set-wake-limit
{ times: number } // from 1 to 1000
```

- The assistant finds the model names with [`models.list-for-tasks`](models.md), which the models
  feature owns. An unknown model is still refused with the names and what each is for, and an
  unknown skill with the skills.
- **`actions`** takes the name of each trigger that a task may wait for, beside the tools. A name
  that fits nothing is refused with the tools and the triggers. To wait partway, a task needs
  `triggers_set` in its list too.
- With no `when`, a one-off starts at once. An ongoing task rests until its first message.
- `tasks.read` and `tasks.runs` change nothing. `tasks.change` changes data, reaches nothing outside
  nixie and widens no access. Its impact says `undoable: false`, because an undo brings back the
  settings, and not what the task did meanwhile.
- The card of **`tasks.create`** shows the model, the skills and how it reports, when they were
  given.
- **`tasks.change`** keeps the task's ID and its thread, and what you leave out stays. A card for it
  shows each field before and after. [Your one yes](#your-one-yes) says which changes open one.
- **`tasks.notices`** has the assistant's changes to tasks on a trigger: each one it made, changed
  or stopped. The conversation shows each as a line, such as "Changed: Slate prices, each Monday at
  09:00 (next: 4 January)", with Undo. The tasks web module draws them through `useTimelineNotes`,
  which takes a `threadID`, so they show in the conversation alone.
- A message that the assistant sends with **`tasks.message`** shows in the conversation as "Sent a
  message to the task “Slate prices”", at the end of the turn that sent it. The tasks web module
  draws these lines from `kernel.activity`, going back as far as the oldest message on the page. A
  message that was refused or rejected has no line, and a forget of the task or of the message takes
  the line away.
- **`tasks.undo`** takes only the latest change of a task. It stops a new task, puts back what a
  change replaced, and brings back a task that the assistant stopped, under its own ID. That task
  starts with its next time.
- An ongoing task that comes back opens a new thread under its own ID, with its brief. The old
  transcript goes as after any stop. The Undo of a stop says first that the task starts without what
  it remembered.
- An undo that takes the only `when` from a one-off whose work is done ends the task, with the
  outcome of its last task run.
- An undo that brings back a stopped task opens its card again. Any other undo opens one when a
  change to the same settings would.
- **`accounts`** become the `onlyUses` of each task run. For a type that the task got no account of,
  the task run gets none. Two accounts with one name go by their IDs.
- **`ownNotes`** gives the effect `tasks.give-own-note`, which always asks. Without it, memory
  refuses a task's write to a fact about the assistant itself, also in a script and after a card.
- A new brief and a new model apply from the next request of an ongoing task, and from the next
  start of a one-off. An ongoing task also gets the new brief as a message. A new `when` replaces
  the wait in the same commit, and `null` takes it away.
- A one-off that isn't working and gets `when: null` would never start again, so `tasks.change`
  refuses that and names `tasks.stop`. A one-off that nothing starts again, such as one whose only
  time has come, ends with the work it does now. A change of anything but its `report` or its `when`
  is then refused as `no-next-start`.
- When the only time of an ongoing task has come, a change of its tools doesn't set the wait again,
  and an undo that would bring that time back leaves it without one.
- When `tasks.create` meets the same name and brief with other settings, its sentence names
  `tasks.change`. Its card shows the settings that it asks for, says that the task is there, and
  names the tools that the task keeps. When you give it another name on the card, it makes a new
  task with those settings, so a create that asks for `ownNotes` always asks you, also when the task
  is there.
- When `tasks.create` gives that task another `when`, it has the effect `tasks.change` too and names
  the task, so your rules about changes of that task apply to this create.
- When **`tasks.message`, `tasks.send` or `tasks.post`** goes to a one-off between its starts, nixie
  keeps the message, says in `note` that the next start reads it, and gives it to the task after the
  brief. Stopping the task drops it.
- Only `tasks.send` takes `asks`. A message with `asks` always wakes, so it refuses `wake: false`.
  It is refused as `resting` for a one-off between its starts, which could leave the asker waiting
  for days.
- A task may call **`tasks.list`**, because a task can message another one and needs its ID. A task
  gets it as it gets any other tool. The list marks its reports as words from outside, and so do
  `tasks.read` and `tasks.runs`, because a task can repeat what it read.
- **`tasks.questions`** returns the name of the tool that each card is about, and filters by it.
- **`passed`** joins what `readPassed` gives for each wait the task has had with the starts that
  tasks itself let go, because the task was held or still worked. Time counts those as fired. The
  time of such a start is when the trigger came.
- Only you may call **`tasks.set-wake-limit`**, so a task or the conversation can't let itself run
  on. Tasks keeps the number, and hands it to threads through `readWakeLimit`. [Coding](coding.md)
  reads it through the same port, because a session and the thread that follows it share the number.
  While nixie can't read what you set, 20 holds.

### The end of a task run

A turn that finishes ends the task run, unless one of these holds:

- a card of its own is open;
- an ask of its own is open;
- a message that wakes it hasn't been read;
- the task is a one-off, and `countWaits` on its thread is above 0. The count includes each wait
  that the task set with `threads.wait`. It also includes each wait that an operation set for the
  task, such as the one for the reply to a mail, until that wait has fired once. It leaves out the
  trigger that starts the task.

An ongoing task keeps its thread, so what it set itself to wait for wakes its next task run. Its
task run ends and reports, because a wait can have no end, and a task run that stayed open for it
would never report and would miss each start.

The last wait of a one-off can lapse, or be stopped, after its turn has ended. No turn follows to
end the task run, so a worker ends it, and reports what the task last said. While the task is
paused, an action of the task run still works, or an answer past the limit on wakes is unread, the
task run stays open.

A wait of a one-off can have no end too. A time of its schedule that comes meanwhile is skipped, as
in v1, and the task's page says so. You end such a wait with a message or a stop. When your message
wakes the open task run, nixie calls `stopEndlessWaits` to stop the waits of the task run's thread
that have no end. It tells the task so in the turn that answers you, and that turn can then end the
task. A wait with an end stays, and so do a wait for a single time and the wait for a reply. A
message from the assistant or from another task stops no wait.

Something that happens, such as a mail, never ends a waiting task run, because it can be the very
thing that the run waits for. The run hears it and goes on, whatever the trigger's `whileRunning`
says. Without that, a task that starts when the conversation goes quiet would never start again
after a wait with no end. A task run with an open turn, card or ask still follows `whileRunning`.

A task run that waits holds no slot, and the task shows as waiting from the end of its turn until
the next turn opens. The agent service says whether a turn is open:

```ts
work.readTurnState(wired, threadID); // 'asking' | 'summing-up' | 'open' | 'over' | 'interrupted' | null
// 'asking': the turn is open, and a request to the model is out
// 'summing-up': the turn is open, and a request for a summary of the transcript is out
```

What a task says as it starts to wait isn't its report. Until that task run ends, the list and the
task's page show the report of the task run before it. The thread on the task's page still shows
what the task said.

When an ongoing task ends itself, the reason it gives takes the place of a report. `tasks.runs`
gives `null` as the report of that task run, and the task's page shows the reason.

### Your one yes

```ts
// tasks.create, in its own commit. Rules keeps that a card is due, and says what it asks
// grant has the tools, the places and a line for each skill and account
const subject = { type: 'tasks.task', id: taskID };
// cause is what led to the task. When another task made it, cause is the new task alone
const rules = await options.rules.offer(tx.wired, subject, grant, cause);
// → { changes, mayStillAsk, refused }, or null when your rules already allow all of it

// Rules' own worker opens the card, as it does for a rule that nixie suggests
await context.act('rules.grant', { subject }, { once: offerID, cause }); // from that worker alone
```

- nixie opens the card by itself, as v1 does. Only rules' worker calls `rules.grant`, so one task
  never has two of these cards, and your yes is always to a card that you saw. No card opens when a
  [rule of yours](rules.md#what-always-asks) allows everything that lets nixie do more. The task
  then gets its rules at once.
- This holds for each task with a `when`, a single time included, and for each ongoing task.
  `readTaskGrant` gives `runsAgain` as true for each of them. A one-off with no `when` starts at
  once, so its first question comes while you are there.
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
- A tool or a place that the task lost and got back shows as added again, because its rules went
  with it.
- The worker reads your rules again as it opens a card. A task that came over from v1 gets no card
  as it comes over. What its rules don't cover asks, as in v1. The first change that gives it more
  opens a card that shows all that the task may then do.

### A task that starts a task

```ts
// In a task that was given tasks.create by name
await act('tasks.create', { name: 'Blue slate', brief: '…', actions: ['web.search'] });
```

- Only a list with `tasks.create` in it, written out in full, gives it. A task with no list doesn't
  have it, and `tasks` alone doesn't give it. `tasks.stop` works in the same way.
- The new task gets no tool, place, skill, account, memory or persona that its starter lacks. When
  it names no tools, it gets its starter's, without `tasks.create` and `tasks.stop`.
- Every `tasks.create` goes through your rules, whoever calls it, a task or a script of a task
  included. When a rule asks, the new task starts after your yes. When a rule refuses, none starts.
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
  words, failed or stopped. When the starter has ended, the report stays on the new task's page, and
  the conversation hears when a start on a trigger fails, when an ongoing task ends itself, and when
  nothing can start the task any more. A stop of the starter leaves the new task working.
- A one-off that needs what the new task finds asks it with `asks`, which keeps the starter's own
  task run open until the answer.
- Nothing limits how deep this goes or how many a task may start. The limit on how many tasks work
  at once holds for all of them together, and `/tasks` shows who started each one.

### What a start tells the task

Each start on a trigger gives the task, after the brief, the time that the start before it opened
and its own, to read from the first up to the second. The first start gets the time that the task
was made. The times come from `tasks_runs.opened_at_ms`. A start that tasks let go doesn't count, so
what happened meanwhile isn't missed.

A brief that another task wrote reads as a message from that task, named by its ID, and never as
yours.

### Asking

1. `tasks.send` with `asks` keeps who was asked, on the task run.
2. The next message from the one asked closes the ask and wakes the task. So does any message from
   you. When the message isn't the answer, the task can ask again.
3. The report of a task that the asker started counts as its next message.
4. When the one asked ends for good before it answers, the ask closes, and the task that asked hears
   why. That wakes it as a message from the one asked would, or from the one that stopped it. After
   a stop or a forget of yours, or a missed only time, it always wakes. A one-off ends so with its
   task run, and any task when it fails or is stopped. This also holds for a start that failed.

- An ongoing task that ends its turn without a message can still answer later, so the ask stays
  open.
- When every question of an ask was forgotten, the ask closes as in step 4.
- A task that asks the same one twice has one ask open. After asking two, it waits for both, and
  still wakes for each.
- Nothing ends a wait by time. The task shows as waiting, with whom it asked and since when, and a
  message from you or a stop ends it.
- An answer past the limit on waking in a row arrives, and the task doesn't wake. The same goes for
  the news that the one asked finished, failed or ended itself, or that a task or the conversation
  stopped it. The task's `problem` says so until your next message wakes it.

### What the assistant hears

| Message to the conversation              | Wakes it                                    |
| ---------------------------------------- | ------------------------------------------- |
| the report of a task run that ended well | as `report` says                            |
| a task run failed, with the last error   | on a trigger, always. Else as `report` says |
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
  onlyUses, // what the starter was held to, and the task's accounts
});
```

- The skills and the model stay as the task has them. A skill or a tool that is gone by the next
  start is left out, and the task is told which.
- What the starter gains later doesn't reach the task.
- Skills keeps a task to its list, through `readTaskSkills`. The list holds names, so the task can
  still read a skill that the assistant writes again under the same name.

### Stored data

| Event                       | Clear                                                                                  | Sealed                                                    |
| --------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `tasks.created`             | all that the task was given but its places                                             | the name, the brief, `when`, the places                   |
| `tasks.changed`             | which fields, all that the task has now but its places, and what of it your yes covers | the same, as they are now, and the places your yes covers |
| `tasks.asked`               | the task run, and the ID of whoever was asked                                          |                                                           |
| `tasks.ask-closed`          | the same, and why: answered, you wrote, or ended                                       |                                                           |
| `tasks.metered`             | the turns that one request counts as, and its dollars, or null when nixie can't tell   |                                                           |
| `tasks.run-ended`, extended | the outcome                                                                            | the last error, for a failure                             |

- `tasks.created` and `tasks.changed` each hold the whole of what the task has from then on, so an
  undo reads the one event before the change. `tasks_tasks` keeps the clear part as one JSON column,
  with the ID of the event that holds the rest. `tasks_runs` keeps the same of what the task had as
  each task run opened, because a one-off works by that to its end.
- A place can be someone's address, so no table holds one. nixie reads a task's places from the
  sealed part of its event, and a forget of the task erases them there. The history of a rule that
  your yes wrote keeps its places, sealed, until you forget the rule.
- `tasks_runs` gains `opened_at_ms`, `ended_at_ms`, `last_active_at_ms`, what started the task run,
  `failure_event_id` and `report_event_id`, the reply that the task run last reported. It also keeps
  the turns, the dollars, and how many requests had no known price, added up as each request ends. A
  request that a stop cuts counts as one with no known price.
- How many times in a row threads may wake each other is a setting of the tasks feature, sealed in
  the event that set it. Forgetting that setting brings back 20.
- The new migration builds both tables again, and reads no older shape of an event.
- `tasks.message-kept` has the task and the sender in the clear, and seals the words. `tasks_kept`
  has a row for each until a start reads it.
- `tasks.undone` names the change, and `tasks_changes` has a row for each change: its task, who made
  it, and the event before it.
- `tasks_skipped` has a row for each `tasks.skipped` event, with its time and reason. `tasks_waits`
  keeps the ID of each wait a task has had, so its late times still show after the wait is replaced
  or ends.

### The pages

- **`/tasks`** opens with the button that pauses all of nixie. Below are the conversation, the tasks
  that work, a region for each reader in `otherWork`, and the tasks that are paused or wait for
  their next time. The page draws each region from its rows, as [coding](coding.md#the-page) says
  for "Coding sessions". The app's web entry adds a module that holds only the watch on those rows'
  events, so they change on the open page. You can filter by state, and clear the filter.
- Each task shows its state, its last activity, two lines of its brief, the trigger in words, its
  next time unless you paused it, how late this start came, whom it waits for, who waits for it,
  which task started it, and how many of its actions are open. Its buttons are there too.
- **`/tasks/ended`** lists past task runs: the task, how it ended, its turns and dollars, when, and
  the time that started it. Above them are the times that came late or were skipped, for every task,
  with why.
- **`/tasks/$taskID`** shows the same facts with the whole brief, then the task's thread, drawn as
  the conversation is, with its steps and what it used. The conversation's line for a message links
  here. A message from a task does so through the `describeThread` of the tasks web module. So does
  a message of tasks itself, such as one about a start that a task missed, because tasks delivers it
  with `about`. A message box sends `tasks.post`.
- **One task run by itself.** A one-off has a new thread for each start, and the page shows the
  newest. The link of a message names its thread, as `/tasks/$taskID?thread=…`, and the page then
  shows that one, at that message. It says which start you are reading, with a link to the newest.
  Each line of `/tasks/ended` links there too. When the transcript of that start was cleaned up, the
  page shows its report from `tasks.runs`.
- The page asks `threads.read` for you, the assistant and others, so what another task said shows as
  soon as it arrives, read or not. A message between two tasks has a type of its own, `tasks.told`,
  with `hasWords`, because the read leaves out a type without it. The brief shows there too, as a
  message from nixie. The page formats only words that the model wrote, by the same rule as
  [the conversation](./conversation.md), so the brief and what you wrote show as they came.
- What a one-off was sent between its starts is in no thread yet. The page lists it from `unread`,
  above the message box, under "Waiting for its next start".
- Its buttons pause, resume, interrupt and stop. After a pause, the page says "Pause requested"
  while a request to the model is out, which `readTurnState` tells it, or while an action that has
  begun still runs. After that it says "Paused". In a pause of all of nixie it says "Paused by
  nixie", and Resume lets this task work through that pause. After a restore, no task works until
  you resume all of nixie. Until then, the page offers Resume only on a task that you paused
  yourself, to end that pause. Change opens a form for every field of `tasks.change`.
- The page splits its open actions into queued and begun with
  `kernel.activity({ about, state: 'open' })`. Before a stop, it lists what the stop cancels and
  what runs to its end.
- The pages show the turns and the dollars of a task run. When nixie knows the price of only some of
  its requests, they say "at least" before the amount. When `dollars` is null, they say that the
  cost is unknown.
- At its foot, `/tasks` has a field for how many times in a row threads may wake each other. When
  nixie can't read what you set, the page says that 20 holds until you set it again.
- `describeTaskFile` links to the task's page in place of the list. A forget of the task names what
  goes, through `describeForget`: its brief, its transcripts and its reports.
- A task's page says "At work…" while the task works. Once a [working line](./activity.md) comes,
  the page draws it there instead, with `useWorkingLine(threadID)`.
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
readMatchWords?(tx, asked, zone): Promise<string | null>; // on triggers.offer: "every Monday at 09:00"
waits.describe(wired, when); // those words for a card or a page, or null when there are none
messages.deliver(wired, threadID, name, { …, about: taskThreadID }); // the thread it tells of, for the link

wakeLimit: { times: number | ((wired) => Promise<number>); tells: string }; // on threads.create

fired.dueAtMs; // when the start was due, or null, so the page can give that time

// The agent
work.readTurnState(wired, threadID); // 'asking' | 'summing-up' | 'open' | 'over' | 'interrupted' | null
```

- `dueAtMs` gives the time that a start was due, also when it came on time. `readPassed` keeps only
  the times that came late or went by.
- Threads asks `wakeLimit.times` in the transaction that writes each message, so a new number holds
  from the next message.
- The kernel doesn't change.

## How it's built

The tasks package and its pages are built. What is left waits for another feature:

1. Pass `accounts` with the first feature that has some, and let the
   [import from v1](import-from-v1.md) carry a task's accounts.
2. Pass `otherWork` with [coding](coding.md).

These v1 tests on `main` hold behaviour to carry over:

- In `modules/tasks/src/task`: `start/plan-task-start`, `message/plan-task-message`,
  `collect-task-wait-sources`, `can-reply-wake`, `write-task-control` and
  `resume/pick-task-resume-action`.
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
- You set on `/tasks` that threads may wake each other once in a row. A task asks another one, and
  the answer arrives without waking it. Your next message wakes it.
- A task works on a model with no known price, and its page says that the cost is unknown.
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
