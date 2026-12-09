# 0008: You set the rules for memory writes

- Date: 2026-10-08
- Updated: 2026-11-17
- Decided by: Not recorded
- Status: decided

## Decision

When an allow rule covers a text write, nixie skips the quote, destination and checker tests. If the
write passes the other checks, nixie applies it at once and posts a notice. You can undo a current
text write when its history is readable. Under the starter rules, nixie runs the memory checks on
the assistant's text writes. When a rule requires approval, nixie records a
[proposal for you to review](../architecture/policy/approvals.md). Nixie records a reference to the
message for each accepted quote. Check the history for the writer and source category.

## Why

- The assistant can act on a planted memory within your limits. nixie checks send and purchase
  permissions separately. [Standing consent through rules](0059-the-rules-are-the-consent.md)
- You can spot a wrong memory in the notice and undo the write.
- You can check the quote in context while its message is readable.

## Rejected alternatives

| Option                                                            | Why not                                                                 |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Require quote, destination and checker tests for every text write | You could have to review writes your rules allow.                       |
| Propose every write                                               | You would have to sift through everyday writes in your approval digest. |
| Skip review only for writes you request                           | You would have to approve facts you mention in passing.                 |
| Save the quote itself as the memory                               | You may need the conversation to understand the quote.                  |
| Approve a write on a matching quote alone                         | The assistant can attach a real quote to an unrelated memory.           |
| Give the checker only the quote                                   | The checker can miss a question or denial around the quote.             |
| Use quotes only to label sources                                  | With only a source label, you have no words to check.                   |
| Cite every event the assistant read that turn                     | You could see unrelated events among the sources.                       |
