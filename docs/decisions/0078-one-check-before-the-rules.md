# 0078: An operation has one check, before the rules

- Date: 2026-12-18
- Decided by: the user
- Status: decided

## Decision

An operation has one optional `check`, which reads the call's input and the store. It answers that
the input is invalid, naming each field to fix, that the operation refuses the call, with the
operation's own refusal, or nothing, and the call goes on. It runs once, before the rules are asked,
and again only when the user edits the call while answering its question. A refusal settles the call
and asks nobody. [Features and operations](../architecture/features.md#operations) shows how a
feature writes its `check`.

## Why

- An author has one question to answer for a call: can it go ahead?
- An operation gains no second property for the same job.

## Rejected alternatives

| Option                                              | Why not                                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| a check of the input beside a precheck of the store | The two names sound like the same thing.                                            |
| input checks in the Zod schema, with `refine`       | Some checks would live in the schema and others in a step, which is hard to follow. |
