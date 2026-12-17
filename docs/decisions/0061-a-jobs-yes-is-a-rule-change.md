# 0061: A job's yes is a rule change

- Date: 2026-12-09
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

When the assistant defines a job whose actions would ask at every job run, nixie asks you once, when
it defines the job. Your yes is a change to your rules and nothing else: the question proposes the
rule changes that let that job's runs act without asking. The yes goes through the path every
proposed rule change takes, as a question whose action widens access. The rules stay the one place
that decides an action, as [decision 0059](0059-the-rules-are-the-consent.md) says. The work is
tracked in [GEO-2957](https://linear.app/zgeoff/issue/GEO-2957).

## Why

- You can read every grant a job holds on the rules page, because each grant is a rule.
- One path to approve a widening keeps one passkey tap and one check of the version read.

## Rejected alternatives

| Option                                       | Why not                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| an approval of the job's own, outside rules  | It would be a second place that decides an action, which the rules page never shows. |
| a table of grants that each job owns         | It would be a store beside the rules, with rows to move on every redefinition.       |
| asking at each job run until a rule is added | The job would never run in the background, which the vision asks for.                |
