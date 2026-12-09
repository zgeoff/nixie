# 0016: Trust your definitions to widen permissions

- Date: 2026-11-19
- Updated: 2026-12-08
- Decided by: Not recorded
- Status: decided

## Decision

nixie applies accepted policy edits from your definitions without asking again, even when you widen
permissions or raise tool budgets. If a rule change you make in the app conflicts with a policy
edit, nixie keeps the in-app change in force. You must approve proposed rules and mandates before
they take effect. You can waive purchase approval in your rules for purchases with unlocked cards.
The safety checks must pass, and your bank's limit still applies. See
[the decision to treat rules as consent](0059-the-rules-are-the-consent.md).

## Why

- You control your definitions, so nixie treats applied policy edits as authorized.
- The assistant can propose broader permissions after reading untrusted content. You decide whether
  to approve those proposals, which keeps the assistant from granting itself those permissions.

## Rejected alternatives

| Option                                                                         | Why not                                                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Ask again in the app for every edit to the definitions that widens permissions | You would have to authorize the same change twice.                        |
| Ask again only for budget raises or new or higher purchase allowances          | nixie would apply other edits while raises and allowances await approval. |
| Require a separate purchase allowance backed by a nixie spending budget        | If you copy the provider's limit into nixie, the two limits can diverge.  |
