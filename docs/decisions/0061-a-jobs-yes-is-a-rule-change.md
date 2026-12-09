# 0061: A job's yes is a rule change

- Date: 2026-12-09
- Decided by: the owner
- Status: decided

## Decision

When nixie defines a job whose tools would ask at every job run, nixie asks you once, when it
defines the job, and your yes is a change to your rules and nothing else. The card proposes an
`except` block that names the job on each ask rule the job's tools always meet, and an allow rule
for each tool that no rule covers. The yes goes through the rule change path that proposed rules
use: its card, passkey, export and undo. The rules stay the one place that decides a call, as
[decision 0059](0059-the-rules-are-the-consent.md) says. The work is tracked in
[GEO-2957](https://linear.app/zgeoff/issue/GEO-2957).

## Why

- You can read every grant a job holds on the rules page, export it to the repo and take it back,
  because each grant is a rule.
- A rule lists its own exceptions in its match fields, so a job's exception never touches a rule
  whose match depends on arguments, destinations, sources or a condition. Those rules keep deciding
  each call.
- One path to approve a widening keeps one passkey gate, one base check and one export.

## Rejected alternatives

| Option                                       | Why not                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------------------- |
| an approval of the job's own, outside rules  | a second place that decides a call, which the rules page, the export and Undo never show  |
| a table of grants that each job owns         | a store beside the rules that a repo edit can't reach, and rows to move on every redefine |
| asking at each job run until a rule is added | the job never runs in the background, which the vision asks for                           |
