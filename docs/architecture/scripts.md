# Scripts

A script is a JavaScript program that the model writes in one tool, `execute`, to use nixie's
operations as functions. Each call it makes is an ordinary action, under the same rules, cards and
sends as a regular tool's. A script holds no process while it waits. nixie keeps what the script
heard, and when an answer comes it runs the program again from the top, giving each call the answer
it had. So a script waits for the user for days, and lives through a restart, at the cost of a few
stored answers.

```mermaid
flowchart LR
  model -->|"execute(code)"| start[scripts.run]
  start --> thread["the script's own thread"]
  thread -->|code and answers so far| engine[a replay in a sandbox]
  engine -->|the calls it wants next| thread
  thread -->|each call, once| kernel
  kernel -->|results| thread
  thread -->|the outcome| model
```

A replay is one run of the program from its first line, with every answer heard so far. The starter
is the thread whose model wrote the script. The outcome is what the model reads at the end: the
state, what the program returned or why it stopped, and one line for each operation it used.

[Threads and triggers](../design/core/threads-and-triggers.md) own the thread that a script runs on.
[Sandboxes](./sandboxes.md) own the sandbox that replays it, and [actions](actions.md) own each
call. A tool set is one way for a model to use nixie's operations. `execute` and the tools that read
and stop a script are one, the regular tools are another, and neither knows of the other. The
[choice of tool sets](../decisions/0070-a-distribution-chooses-the-model-tools.md) belongs to a
distribution.

## What the model can call

The description of `execute` ends with a list of what a script can call. The distribution says once
which operations start loaded, and the regular tools and `execute` both follow that. The regular
tools send a definition for each operation that starts loaded, and `tool_search` finds the rest.
`execute` lists each one that starts loaded as a function, with a sketch of its input, a rougher one
of its result and the whole description that the regular tool has. `nixie.scripts.help({ area })`
gives the rest:

```text
reminders: set and change reminders for anything owed by a time.
nixie.reminders.set({ name: string; note: string; when: { at: string } | { schedule: … } }): { reminderID: string; timing: string; next: (string)[] } — Sets a reminder that comes once or repeats, and returns its reminderID, its time in words and its next 3 times. …
Help has more: nixie.reminders.cancel, nixie.reminders.edit, nixie.reminders.skip, nixie.reminders.snooze.

These areas have functions too. Call nixie.scripts.help for an area before you call one of its functions:
backups: take a backup now, and read how the backups are.
triggers: nixie.triggers.list, nixie.triggers.set
```

A function goes by its tool's name, so a model that has both tool sets learns one name for each
operation. The part before the first underscore is the area: `triggers_set` is `nixie.triggers.set`.
An operation whose tool has no name of its own goes by the operation's name, and so does a connected
server's tool. Rules, records and stored answers keep the operation's name, so a new name for a tool
changes none of them.

The list lets a model act in its first script, where it would otherwise spend one or more scripts on
finding out what there is. When the list shows some functions of an area, it names the others too,
because a model would otherwise take the ones it sees for all there are. An area can hold functions
of several features, so the list gives a feature's line only for an area that holds all of that
feature and nothing else. For any other area, it names the functions. nixie builds the list from
what each operation already has, so a feature author writes nothing for it. When a description names
another tool, the list shows the name of its function instead, because a script can't call the tool.
When the distribution adds a sentence about another tool to a description, the list shows that
sentence only while a script can call the other tool too. The code that picks the functions for the
list also picks them for the check of a script's calls, so the two agree on which operations are
functions.

The description of `execute` also says what the model can do with nixie, such as schedule reminders.
No feature can name another, so the distribution gives the phrases, each for one operation. A thread
reads only the phrases whose operations its scripts can call. The distribution gives the example the
same way. Both are part of the tool's form, so a thread that gains or loses one of those operations
opens a new transcript.

Help gives every field of an area with its description, and what each function returns, in the same
words as the list. For a word that names no area, help also gives the functions that match it, by
the search behind `tool_search`.

The list shows each result because a model otherwise guesses its fields, and a script that reads
`body` where the function returns `note.body` loses the text without an error. The sketch of a
result goes two objects deep, which reaches the fields of a record in a wrapper and those of each
item in a page. An object further down shows as `object`, and a field that takes one of a few fixed
texts shows as `string`.

A transcript keeps the list it opened with. A change to the list opens no new transcript, because
the model would lose what it read. When functions come or go, such as when a server connects, the
turn's news names them, and the next transcript opens with the new list. Help and each new script go
by the functions that are there now. A function whose input or result changed in an upgrade keeps
its old sketch until the next transcript.

A connected server writes the names of its fields as well as its descriptions. The list and help put
both in quotes on the line of their area or function, with each quote and line break escaped, so no
server can write a line that passes for one of nixie's. A line of nixie's own says that the words
come from outside.

## The same path each time

A replay hears its answers in the order that the script first heard them, so nixie stores an answer
before any program hears it. For the same reason, the clock stands at the time when the script was
started, and the zone of its dates, the seed of its random numbers and the list of functions, each
with the name the script calls it by, are fixed at its first step. So a script still finds its
functions after it waits over an upgrade that renames a tool. The engine gives a program nothing
else that can change: no module, file, timer or network. A value that differed between two replays
would send the program down another path, where it asks for calls that it never made. When a program
does stop asking for something it heard, such as after an upgrade of the engine, the script ends and
its outcome says so.

A call's key is its operation and its count: the second `notebook.read` keeps its key whatever the
script does between. nixie looks up every call that already has an action before any new call acts,
so a crash between an action and its stored answer never makes the action run twice. A repeat gets
the first action's result, even when the program now passes other input, because that action is what
happened.

A restore ends each script that was unfinished in the backup, even when the user has already resumed
nixie. The backup may lack a call that the script made after the backup was taken, so going on could
send the same thing twice. The caller hears that part of the work may have happened.

nixie keeps its own copy of each answer, in the words the program heard, though the kernel keeps
most results. An operation can go while a script waits, and an upgrade can word a result in another
way, and either would change the program's path. The copy quotes the action, so a forget of the
action takes the copy too.

## What a script may do

A script's thread follows its starter. It may use what the starter may use, its calls count against
the starter's limits, and it ends with the starter's work, so a task gets no way round its limits by
writing a program. The operations of scripts themselves, and those that only fill the model's
context, are never functions, so no script starts another. Neither is the one that reads back what a
thread's tools returned, because a script's thread keeps no such record. Only the user and the
starter may read or stop a script. A thread that may start scripts may read and stop its own with no
further grant, because a script that its starter can't stop would be of no use.

When a script's call asks for "this conversation" or for the caller's own proposals, nixie answers
for the starter, because nobody writes to the script's own thread. When a script is stopped while
its starter goes on, what the script set stays, such as a wait or the schedule of a task.

nixie reads the program's syntax before it stores a script. It refuses a function that isn't there
and any use of `nixie` that hides which function is called, so the operations a script names are
known before one of them acts. A program can still change what its replay sends back, so nixie
trusts none of it: a call to an operation that the code doesn't name, or a call out of turn, ends
the script before anything acts. nixie can therefore give the model, once at the start, the
instructions that every one of those operations needs read first, and nothing runs until the model
has read them. The check parses in a process of its own, because a program that nests deep enough
crashes its parser.

Two operations can read as one function, because names go to camel case. A script gets neither,
since either guess could act in the wrong place. The regular tools offer both under their own names.
A script doesn't get a connected server's tool whose name can't stand after a dot in JavaScript,
such as `2fa`, and the regular tools offer that one too.

## Answers

A call that waits for a card or a send keeps the script waiting. Every other end is an answer: a
result, or an error that the program can catch, with the kind of refusal and its reason. A send
whose end nobody knows is such an error, and its reason tells the program to look before it repeats.
When that send settles later, the caller gets one message about it, because the script has gone on.

Answers that come close together are stored and heard together, since each round costs one replay.
Nothing depends on which ones arrive together, only on the order that was stored.

A script ends once the program ended and every call it made has settled, also a call that it never
waited for. Otherwise the outcome would leave out an action that still waits for the user.

## The sandbox

Every script replays in one sandbox with no network, and each replay gets a new process and a new
engine. So a replay that dies, as one can when endless recursion crashes the engine, takes no other
script with it. A replay leaves nothing behind that the next one could find. A flaw in the engine
could still let one script read another's words there. Both belong to the user, and the sandbox
reaches nothing else.

The engine is `quickjs-wasi`, pinned to one version, because an upgrade can change the path of a
stored script. It lets nixie set the clock and the limits on memory and time. nixie puts its own
seeded generator in place of the engine's random numbers. `node:vm` let a script reach the process
around it, `isolated-vm` doesn't load in Bun, and `quickjs-emscripten-core` gave scripts the real
clock and new random values.

nixie tells a fault of the script from a fault of the sandbox. A program that runs too long, uses
too much memory or waits for something that never comes ends its script. A replay that dies is tried
once more, and a second death with nothing new heard ends the script. A sandbox that can't open, or
that stops answering, says nothing about any script, so its scripts wait and start again in the next
one. A script can also break each sandbox it runs in, so nixie ends a script after many tries in a
row with no answer.

## What the model hears

The turn that calls `execute` waits a short while for the end. When a script takes longer, or a card
waits, the turn goes on, and one message brings the end. Either the turn or the message tells the
caller, never both: the commit that stores the outcome also settles which. After a restart no turn
waits any more, so every end comes as a message. When the caller has ended, its own starter gets the
message.

nixie can stop a script after one of its actions ended and before the script heard of it, such as
one that the user has just approved. The outcome lists that action too, so the caller knows not to
do it again.

An interrupt of the turn while it waits stops the script too: a step under way starts no further
call, nixie calls off an action that the rules still judge, and open cards close. No message
follows, because it would start another turn. The call to `execute` ends once that stop is stored,
or after a few seconds when nixie can't store it. When nixie dies while the call is open, it stops
the script after it starts again, before it ends the call. A stop of nixie looks the same to a turn
and leaves the script to go on, so only an interrupt by the user is told to the script. Once the
turn has gone on, interrupting it leaves the script alone.

A program can show the model up to 4 pictures that its starter may open. They go with the outcome,
in the turn or in the message. When the user has forgotten one before the message goes, the message
brings none.

A program can put any answer into any text, so nixie can't tell which words of a result came from
outside. The model reads the whole result as text from outside. When any answer was private, the
whole outcome is, and the message gives the state and no words.

## Forgetting

The code copies the action that started the script, so a forget of that action takes the code, and
the script ends. A forget of an answer that a script heard ends it as well, because no replay could
reach the same place without it. The outcome goes with the action that started the script, with each
action it lists and with each source of the answers the script heard. A forget of the message that
asked for a script leaves the script, as it leaves any other action, because
[a forget is narrow](../decisions/0072-forget-is-narrow.md).
