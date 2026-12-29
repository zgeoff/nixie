# Scripts

The assistant can write a short program to do several things with nixie's tools. For example, it can
read a list of appointments from a note, pick the ones that need a reminder and set each reminder.
The assistant can leave that work to the script instead of asking the model what to do after each
result. If a reminder needs approval, the script can wait for days without keeping a program
running.

```mermaid
flowchart TD
    Assistant -->|Program| Thread[Script thread]
    Thread -->|Program and answers so far| Sandbox[Replay in a sandbox]
    Sandbox -->|Next tool call| Server[Server]
    Server -->|Needs approval| User
    User -->|Answer| Server
    Server -->|Recorded result| Thread
    Sandbox -->|Finished| Outcome[Outcome]
    Outcome --> Assistant
```

The server keeps the program and the answers so far in the script's own [thread](threads.md). Each
time more answers arrive, a [sandbox](../platform/sandboxes.md) replays the program from the
beginning.

## Why replay doesn't repeat the work

Suppose the user adds an appointment to the note while the script waits for approval. If the script
read the note again, it could set a reminder for a different appointment. On replay, the script gets
the original note back. Only a new call to read the note can reveal the edit.

The server saves each answer before the program sees it and gives the answers back in the same
order. Even a change of date could send the program down a different path, so the server keeps the
clock, time zone, sequence of random numbers and available function names the same on each replay.
The program can't read files or use the network directly. If a replay skips an answer that the
script used before, nixie stops the script.

A crash can fall between a successful action and the script learning the result. The server
recognises each call by the operation and how many times the script has called it. It can therefore
look up the [action](../policy/actions.md) that set the second reminder before trying to set it
again.

Restoring a [backup](../platform/backups.md) breaks that guarantee. The copy might predate a
reminder that the script has already set. nixie ends unfinished scripts from the copy and reports
that some work may have happened.

## Whose permission counts

A script works within the limits of the conversation or [task](tasks.md) that started it. It can't
start another script to get around those limits. A wait the script sets on the caller's behalf can
survive the script itself.

The assistant can look up [tools](tools.md) while writing the program. Before the first action,
nixie checks which operations the program names and whether the model has read the instructions they
require. The program can refer to a function by an alias or pass it as a value. It still has to name
the function before it runs so nixie can make the same functions available on every replay. The
server checks each call that comes back from the sandbox against the program. A call the program
didn't name or a call out of sequence ends the script.

Each action still goes through the user's [rules](../policy/rules.md). The user can approve one
reminder and decline the next. Declining gives the program an answer it can handle. It doesn't undo
the first reminder.

## When the assistant hears back

A short script can answer in the turn that started it. When the assistant moves on, for example
while a [card](../policy/cards-and-answers.md) waits, the outcome comes back as a message. The
server saves the outcome and the choice of delivery method together, so the same result can't reach
the assistant both ways.

A script normally finishes only after it has answers for all its calls. An
[uncertain send](../policy/sends.md) counts as an answer because the program needs to know that
trying again could cause a duplicate. If the service confirms delivery later, the caller gets a
separate message. Since a program can mix outside text with anything it writes, the model treats the
whole result as coming from outside.

## What stops a script

Interrupting the assistant while it waits for the script stops the script too. Once the assistant
has moved on, interrupting that turn leaves the script alone. The user or the caller can still stop
it separately. The outcome accounts for actions that finished even if the program never heard the
answers.

[Forgetting](../../decisions/0072-forget-is-narrow.md) the message or action that started the script
leaves the program in place. The script keeps its own answers and report. For example, if the user
forgets the appointment note while the script waits, it can still set reminders from the list it
read earlier. To prevent further work, the user can stop the script.
