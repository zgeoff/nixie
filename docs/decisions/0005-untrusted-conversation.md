# 0005: The conversation carries no taint flag

- Date: 2026-10-07
- Updated: 2026-12-08
- Decided by: the user
- Status: decided

## Decision

nixie keeps no taint flag on conversations, job runs or workers. It checks each tool call's action
and destinations. When an allow rule covers the action and its destinations and other policy checks
pass, nixie can act without asking, even if outside content prompted the call. See
[standing consent through rules](0059-the-rules-are-the-consent.md).

## Why

- The model needs to read the material you ask nixie to work with. Outside content can stay in
  context across turns, so a taint flag would tell nixie little about a particular call.
- You set routine limits once. nixie matches rules without asking a model what you meant.

## Rejected alternatives

| Option                                                              | Why not                                                                |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Set a taint flag on outside free text and exempt structured results | Structured search results can still contain outside text.              |
| Clear taint at your next message                                    | The model can still have the outside content in context.               |
| Track taint per task, job run or worker                             | nixie checks permissions for each call.                                |
| Ask before sending without standing destination permission          | Eligible calls can use verified typed consent.                         |
| Keep outside content out of the planner                             | The planner needs to read the material you ask it to work with.        |
| Clear a job's taint when you approve the action                     | Your approval covers the action. The job still holds the same content. |
| Rely on the model alone to decide whether you asked for the action  | Outside content can influence the model's decision.                    |
