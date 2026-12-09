# 0016: Trust your definitions to widen permissions

- Date: 2026-11-19
- Updated: 2026-12-08
- Decided by: Not recorded
- Status: decided

## Decision

nixie applies accepted policy changes from your definitions without asking again, including changes
that widen permissions or raise a tool budget. You must approve any widening that starts in the app.
You can allow purchases in your rules within the limits your payment provider enforces. See
[the decision to treat rules as consent](0059-the-rules-are-the-consent.md).

## Why

- You control the source of your definitions, so nixie treats an edit there as authorization.
- The assistant can propose broader permissions after reading untrusted content. nixie requires your
  approval to keep the assistant from granting itself those permissions.

## Rejected alternatives

| Option                                                                            | Why not                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Ask again in the app for every edit to the definitions that widens permissions    | You would have to authorize the same change twice.                       |
| Ask again only when definitions raise budgets or add or raise purchase allowances | One set of policy changes would take effect in two stages.               |
| Require a separate purchase allowance backed by a nixie spending budget           | If you copy the provider's limit into nixie, the two limits can diverge. |
