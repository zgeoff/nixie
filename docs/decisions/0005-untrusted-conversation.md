# 0005: The conversation is always untrusted

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: Not recorded
- Status: decided

## Decision

nixie always treats the conversation as untrusted and never sets a taint flag on it. You can
authorize an action at a destination, whatever prompted the action, by setting a rule as described
in [The rules are the consent](0059-the-rules-are-the-consent.md).

## Why

- When you ask nixie to work with outside content, the model needs to read it. While the model still
  has that content in context, nixie learns little from a taint flag about how to handle each later
  request.
- You set the limits in your rules. You can give nixie the same permission for an action at a
  destination whether you asked for the action or outside content prompted it.

## Rejected alternatives

| Option                                                                      | Why not                                                                                            |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Set a taint flag on outside free text and exempt structured results         | Structured search results can still contain outside text.                                          |
| Clear taint at your next message                                            | The model still has the outside content in context.                                                |
| Track taint per task, job run or worker                                     | An action's permissions would depend on what the task or worker read.                              |
| Keep outside content out of the planner                                     | The planner needs to read the material you ask it to work with.                                    |
| Clear a job's taint when you approve the action                             | When you approve the action, nixie learns nothing about whether to trust the content the job read. |
| Ask before acting at every destination without separate standing permission | You can authorize the action and its destination in one rule.                                      |
| Let a model decide whether you asked for the action                         | Outside content can steer the model making that judgment.                                          |
