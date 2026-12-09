# 0005: The conversation carries no taint flag

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: the owner
- Status: decided

## Decision

nixie checks permissions at the destination for each conversation action. It keeps no conversation
taint flag. To give standing consent for eligible actions and destinations, set a rule that matches
both. See [You give nixie standing consent through rules](0059-the-rules-are-the-consent.md).

## Why

- When you ask nixie to work with outside content, the model needs to read it. While the model still
  has that content in context, nixie gets little help from a taint flag when deciding how to handle
  each later request.
- You set the limits in your rules. When both actions meet those limits, you can give nixie the same
  permission for an action you request and one that outside content prompts.

## Rejected alternatives

| Option                                                                             | Why not                                                                                              |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Set a taint flag on outside free text and exempt structured results                | Structured search results can still contain outside text.                                            |
| Clear taint at your next message                                                   | The model can still have the outside content in context.                                             |
| Track taint per task, job run or worker                                            | nixie would use what the task or worker read to decide which permissions apply.                      |
| Keep outside content out of the planner                                            | The planner needs to read the material you ask it to work with.                                      |
| Clear a job's taint when you approve the action                                    | When you approve the action, you tell nixie nothing about whether to trust the content the job read. |
| Ask before acting at each destination unless you give separate standing permission | You can authorize an eligible action at its destination with one rule.                               |
| Rely on the model alone to decide whether you asked for the action                 | Outside content can influence the model's decision.                                                  |
