# 0008: You set the rules for memory writes

- Date: 2026-10-08
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

In your rules, set which memory writes need approval. The starter rules allow memory writes. nixie
applies allowed writes at once and posts a notice. You can undo the write. When an ask rule matches
or no rule matches, nixie asks you a question about the write.

The assistant cites the subjects that support a memory's text, never single events. nixie labels
each source by its subject type.

## Why

- If someone plants a memory, the assistant can act on it within your limits. nixie checks send and
  purchase permissions separately.
  [Standing consent through rules](0059-the-rules-are-the-consent.md)
- You can spot a wrong memory in the notice and undo the write.
- You can open a cited subject to check whether it supports the memory.
- A memory is its own item. [Forgetting the note it cites](0072-forget-is-narrow.md) erases every
  version of the note and leaves the memory intact.

## Rejected alternatives

| Option                                                                              | Why not                                                                                          |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Require a typed quote, a destination check and a checker when no allow rule matches | You would have to review writes that the checker cannot confirm.                                 |
| Propose every write                                                                 | You would have to review everyday writes in your approval digest.                                |
| Skip review only for writes you request                                             | You would have to approve facts you mention in passing.                                          |
| Approve a write based only on a matching quote                                      | The assistant can attach a real quote to an unrelated memory.                                    |
| Give the checker only the quote                                                     | The checker can miss a nearby question or denial.                                                |
| Keep the quote as a label only, with no checker                                     | The assistant rarely passes a quote, so the label shows nothing.                                 |
| Label a memory by every event its turn read                                         | One email in a turn would label every memory from that turn.                                     |
| Cite single events                                                                  | The original concern was losing the citation if one version disappeared while the note remained. |
