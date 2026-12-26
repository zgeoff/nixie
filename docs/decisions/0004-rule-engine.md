# 0004: nixie owns the rule engine

- Date: 2026-10-07
- Updated: 2026-12-17
- Decided by: the user
- Status: decided

## Decision

nixie defines the rule format and uses Common Expression Language (CEL) for optional rule
conditions. A condition runs with bounded input and work, never sees an argument that holds a
secret, and can read the local time.

Rule names carry no precedence. The ruling order is fixed:

1. A matching deny refuses.
2. Otherwise, a deny or ask whose condition can't be evaluated asks, and so does any matching ask.
3. Otherwise, any matching allow allows.
4. Otherwise, the action asks.

A ruling credits every matching rule of the kind that decided, each with its item version.

## Why

- You can read a plain-language summary of a rule's fixed restrictions.
- nixie compares fixed fields, so it can tell whether a rule change widens access.
- When a ruling decides an action, you can see every rule that decided it.
- To use a CEL condition, write it in the supported subset and add a note.

## Rejected alternatives

| Option                                | Why not                                                                                                   |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Precedence among rules by their names | Names never changed a ruling, only which rule its reason credited (checked in the code, 2026-12).         |
| Cedar                                 | Maintainers would need Rust expertise to patch the evaluator (assessed 2026-10).                          |
| Open Policy Agent (OPA)               | Maintainers would have to make nixie's Rego policies report which rule decided a call (assessed 2026-10). |
| CEL as the whole engine               | If nixie used expressions in place of fixed fields, proving that an edit narrows access would be harder.  |
