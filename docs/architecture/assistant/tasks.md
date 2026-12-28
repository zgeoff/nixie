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

The conversation can start a task, and one task can start another. The [thread](threads.md) that
asked for the work is the starter. The [agent](agent.md) can finish a turn while the task still has
work waiting.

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

A check that the assistant opens beside the conversation can pass on only what it has itself.
Suppose the assistant opens one to compare ferry fares and lets it do nothing but start and change
tasks. A task that the check starts gets none of the user's notes or memory, and the check can't add
them to a task that already exists.

A scheduled task can start while the user is away. If it needs access the user's
[rules](../policy/rules.md) don't cover, nixie can offer to save a rule for that task. The user can
leave the offer on a [card](../policy/cards-and-answers.md) while the task works. Accepting it
changes the rules for future actions too. When the task loses a tool or place, nixie removes the
corresponding grants once the work that began with them has ended. A tool server being offline does
not by itself take the tool away from the task.

## Who hears the result

When a turn ends, nixie checks whether questions, requests for answers or unread messages can still
wake the task. It saves that decision together with the end of the turn. A restart between the two
could otherwise strand a task with nothing left to wake it.

The task reports the reply of the turn that ends the task run. A reply that the assistant gives
while the task run still waits is progress, and nixie never reports it. If the task has no answer,
nixie can tell its starter how the work ended. A failure on a scheduled start needs a separate
notice because nobody is waiting for a reply. If the task that started the work has ended, the
conversation can still hear about the failure.
