# 0061: A job's yes is a rule change

- Date: 2026-12-09
- Updated: 2026-12-20
- Decided by: the user
- Status: decided

## Decision

When the assistant defines a job (a task's scheduled work) whose actions would ask at every job run,
nixie asks you once, when it defines the job. Your yes is a change to your rules and nothing else.
The question proposes these rule changes:

- an exception that names the job, added to each ask rule that matches every action the job takes;
- an allow rule that names the job, for each action that no rule covers.

Each exception and each allow rule matches the job's own subject in the action's cause, which is the
list of subjects that led to the action, as
[decision 0065](0065-a-cause-is-a-list-of-subject-references.md) defines it. It also matches the
`tasks.run` subject type that the cause of every job run holds. So it covers that job's runs and no
other job. The yes never touches a deny rule, or a rule whose match depends on arguments,
destinations, a price, what an action uses or a condition. Those rules keep deciding each action.

The yes goes through the path every proposed rule change takes, as a question whose action widens
access. The rules stay the one place that decides an action, as
[decision 0059](0059-the-rules-are-the-consent.md) says. The work is tracked in
[GEO-2957](https://linear.app/zgeoff/issue/GEO-2957).

## Why

- You can read every grant a job holds on the rules page, because each grant is a rule.
- A rule lists its own exceptions in its match fields, so a job's exception never loosens a rule
  that judges each action by its content.
- One path to approve a widening keeps one passkey tap and one check of the version read.

## Rejected alternatives

| Option                                       | Why not                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| an approval of the job's own, outside rules  | It would be a second place that decides an action, which the rules page never shows. |
| a table of grants that each job owns         | It would be a store beside the rules, with rows to move on every redefinition.       |
| asking at each job run until a rule is added | The job would never run in the background, which the vision asks for.                |
