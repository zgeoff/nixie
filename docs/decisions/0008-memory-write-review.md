# 0008: You set the rules for memory writes

- Date: 2026-10-08
- Updated: 2026-12-09
- Decided by: Not recorded
- Status: decided

## Decision

When your rules allow a memory write, nixie applies it at once and shows a notice. You can undo the
write. The starter rules allow memory writes. When a rule requires approval, nixie uses the usual
approval process. When the assistant sets a memory's text, it cites the events it used. nixie labels
each source by its event type.

## Why

- The assistant can base a choice within your limits on a planted memory. nixie still checks your
  rules before it sends or spends. [The rules are the consent](0059-the-rules-are-the-consent.md)
- You can spot a wrong memory in the notice and undo the write.
- You can open a cited event to check whether it supports the memory.

## Rejected alternatives

| Option                                                   | Why not                                                          |
| -------------------------------------------------------- | ---------------------------------------------------------------- |
| Require a typed quote, a destination check and a checker | You had to review writes the checker could not confirm.          |
| Propose every write                                      | You would have to review everyday writes in the approval digest. |
| Apply only writes you explicitly request                 | You would have to approve facts you mention in passing.          |
| Save the quote itself as the memory                      | You may need the conversation to understand the quote.           |
| Approve a write on a matching quote alone                | The assistant can attach a real quote to an unrelated memory.    |
| Give the checker only the quote                          | The checker can miss a question or denial around the quote.      |
| Use quotes only to label sources                         | You lose the source label when the assistant omits the quote.    |
| Cite every event the assistant read that turn            | You would see unrelated events among the sources.                |
