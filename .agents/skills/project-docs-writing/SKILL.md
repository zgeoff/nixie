---
name: project-docs-writing
description:
  'The one docs-writing rule nixie replaces: a doc links the Linear issue for planned work or an
  open choice, and how its docs name the person a deployment works for. Load it beside docs-writing
  before you write, edit or review prose in nixie.'
metadata:
  kind: rule-set
---

# nixie docs writing

## Departures

- When a doc mentions planned work or an open question, link its Linear issue in the nixie project,
  and keep the question in the issue. The "Describe the system as it is now" rule of the
  `docs-writing` skill leaves tracker links out of docs. nixie's designs describe work not yet
  built, so link the issue to keep one copy of each open question.

## The person nixie works for

- Address the person nixie works for as "you". In an architecture doc, call them "the user" instead.
- In a skill, call that person "the user" too. A skill's "you" is the agent that reads it.
- Write "you" only for an action that person takes: "memory shows in 2 ways", not "you see memory in
  2 ways".
- Never call that person "the owner".
- In a decision record, write "Decided by: the user". This replaces the design-docs template's "the
  owner".

## Runs

- Never write "run" as a bare noun. Name which run it is, such as a job run, a task run or a CI run.
  "Run" as a verb needs no noun.
