---
name: project-docs-writing
description:
  "nixie's departure from docs-writing (where planned work and open questions live) and nixie's own
  wording rules: what to call the person nixie works for, and 'run' as a noun. Load it beside
  docs-writing before you write, edit or review prose in nixie."
metadata:
  kind: rule-set
---

# nixie docs writing

## Departures

- Write planned core work and its open questions in the design in `docs/design/` that covers them.
  Keep the order and the status in the GitHub tracking issue alone. When no design covers planned
  work, link its Linear issue, and keep the question there. The "Describe the system as it is now"
  rule of the `docs-writing` skill leaves tracker links out of docs, but a link here keeps one copy
  of each open question.

## The person nixie works for

- Address the person nixie works for as "you". In an architecture doc, call them "the user" instead.
- In a skill, call that person "the user" too. A skill's "you" is the agent that reads it.
- In a tool's description, write "you" for the assistant, as the `project-code-style` skill says.
- Write "you" only for an action that person takes: "memory shows in 2 ways", not "you see memory in
  2 ways".
- Never call that person "the owner".
- In a decision record, write "Decided by: the user". This replaces the design-docs template's "the
  owner".

## Runs

- Never write "run" as a bare noun, because nixie has several kinds. Name which run it is, such as a
  job run, a task run or a CI run. "Run" as a verb needs no noun.
