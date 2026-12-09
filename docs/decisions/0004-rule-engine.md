# 0004: nixie owns the rule engine

- Date: 2026-10-07
- Status: decided

## Decision

nixie defines the rule format and decides how matching rules combine to allow, ask or deny. It uses
Common Expression Language (CEL) only to evaluate optional rule conditions.

## Why

- You can read the fixed parts of a rule in plain language.
- nixie can compare fixed rule fields to recognize edits that only narrow access and apply them
  without asking again.
- nixie controls which rule takes precedence and can show you which rule decided a call.
- You can write conditions in CEL when the fixed fields cannot express them.

## Rejected alternatives

| Option                  | Why not                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| Cedar                   | Maintainers would need Rust expertise to patch the evaluator (assessed 2026-10).            |
| Open Policy Agent (OPA) | Maintainers would have to add rule attribution to nixie's Rego policies (assessed 2026-10). |
| CEL as the whole engine | nixie could no longer use fixed fields to tell whether an edit widens access.               |
