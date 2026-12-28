# Tasks and their work

A task keeps a brief and the conditions under which it starts. Each time the task starts, nixie
opens a task run. The assistant can take several turns on the same task run, including turns after
the user answers a question.

```mermaid
flowchart TD
    Start[Message or trigger] --> Work[Task run]
    Work --> Turn[Assistant turn]
    Turn -->|Waiting for an answer| Wait[Open task run]
    Wait -->|Answer| Turn
    Turn -->|Finished with no work waiting| Report[Report or notice]
    Turn -->|Failed| Report
    Report --> Starter[Starter or conversation]
```

A starter is the thread that asked for the work. [Threads and triggers](threads.md) describes when a
message wakes a thread. The [agent](agent.md) controls each turn, and tasks decide whether the work
continues after that turn.

## What carries over

An ongoing task keeps its thread between starts. A wait it sets for itself can wake it for another
task run. A one-off task gets a separate thread for each start, so a wait the thread sets for itself
keeps that task run open. If the last wait expires after the turn ends, nixie checks again for work.
There might never be another turn to close it.

The difference matters for a brief such as “Report stock changes since last time.” A one-off task
gets its brief, the previous start time and messages that arrived between starts. A trigger the task
skipped did no work, so it cannot advance the time the next report starts from.

## What one task can give another

A task can pass on only what it had when its work began and still has now. A task that just lost
access to an account cannot give it to another task. A task that just gained access has to reach its
next start before it can pass that access on.

For work that can start while the user is away, nixie can offer [rules](../policy/rules.md) for the
access the user's rules leave uncovered. The offer can wait on a
[card](../policy/cards-and-answers.md) while the task works. Accepting it changes the rules for that
task. When the task loses a tool or place, nixie removes the corresponding grants once the work that
began with them has ended. A tool server being offline does not by itself take the tool away from
the task.

## Who hears the result

A finished turn can leave questions, requests for answers or unread messages that wake the task.
nixie checks these in the transaction that records the end of the turn. Otherwise a restart could
leave a task waiting for a judgement that never comes.

The task can send its last reply as a report. If the task has no answer, nixie can tell its starter
how the work ended. A failure on a scheduled start needs a separate notice because nobody is waiting
for a reply. If the task that started the work has ended, the conversation can still hear about the
failure.
