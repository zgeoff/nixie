# 0004: nixie owns the rule engine

- Date: 2026-10-07
- Decided by: the user
- Status: decided

## Decision

nixie defines the rule format and sets precedence among matching allow, ask and deny rules. It uses
Common Expression Language (CEL) for optional rule conditions.

See
[how nixie matches rules and checks edits](https://github.com/zgeoff/nixie/blob/47e72bf4796e05205413875a752b34d55bcced77/docs/architecture/policy/rules.md).

## Why

- You can read a plain-language summary of a rule's fixed restrictions.
- When nixie compares fixed fields and proves that a destination edit narrows access, it can apply
  the edit without asking again.
- When nixie applies a rule to decide a call, it can show you the rule.
- To use a CEL condition, write it in the supported subset and add a note.

## Rejected alternatives

| Option                  | Why not                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------- |
| Cedar                   | Maintainers would need Rust expertise to patch the evaluator (assessed 2026-10).                          |
| Open Policy Agent (OPA) | Maintainers would have to make nixie's Rego policies report which rule decided a call (assessed 2026-10). |
| CEL as the whole engine | If nixie used expressions in place of fixed fields, proving that an edit narrows access would be harder.  |
