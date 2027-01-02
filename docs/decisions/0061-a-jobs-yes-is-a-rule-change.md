# 0061: A task's yes is a rule change

- Date: 2026-12-09
- Updated: 2027-01-02
- Decided by: the user
- Status: decided

## Outcome

nixie has no tasks. While it had them, your yes to a
[task's access](https://github.com/zgeoff/nixie/blob/25a84c92b681145b81527f3435d9fc4606f6b19f/docs/architecture/assistant/tasks.md)
changed your rules. The original restriction to actions inside nixie did not last: a grant could
cover places listed on the card. When a task lost a tool or place, nixie withdrew the corresponding
permission once all work that began with that permission had ended.

## Decision at the time

When the assistant creates a task whose tools would ask at every run of the task, nixie can ask you
once, when the assistant offers you the task's rules. Your yes is a change to your rules and nothing
else. The question proposes these rule changes:

- an exception that names the task, added to each ask rule that matches every action of a tool the
  task was given;
- one allow rule that names the task and lists each of those tools whose actions no rule covers.

Each exception and the allow rule match the task's own subject in the action's cause, which is the
list of subjects that led to the action, as
[decision 0065](0065-a-cause-is-a-list-of-subject-references.md) defines it. They also match the
`tasks.run` subject type that the cause of every task run holds. So the yes covers that task's runs
and no other task. nixie takes back the rule changes once the task ends. The yes never touches a
deny rule, or a rule whose match depends on arguments, destinations, a price, what an action uses or
a condition. Those rules keep deciding each action. Neither an exception nor the allow rule covers
an action that reaches a place outside nixie, so an ask rule that you wrote still asks before such
an action.

The yes goes through the path every proposed rule change takes, as a question whose action widens
access. The rules stay the one place that decides an action, as
[decision 0059](0059-the-rules-are-the-consent.md) says. The work is tracked in
[GEO-2957](https://linear.app/zgeoff/issue/GEO-2957).

## Why

- You can read every grant a task holds on the rules page, because each grant is a rule.
- Each exception sits in the match fields of one rule, so a task's exceptions loosen only the rules
  nixie adds them to, and never a rule that judges each action by its content.
- One path to approve a widening keeps one passkey tap and one check of the version read.

## Rejected alternatives

| Option                                        | Why not                                                                              |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| an approval of the task's own, outside rules  | It would be a second place that decides an action, which the rules page never shows. |
| a table of grants that each task owns         | It would be a store beside the rules, with rows to clear when the task ends.         |
| asking at each task run until a rule is added | The task would never run in the background, which the vision asks for.               |
