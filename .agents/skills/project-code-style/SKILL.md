---
name: project-code-style
description:
  "nixie's code-style rules beside the shared ones: how to keep the name of a method that a library
  calls by name, such as a driver's executeQuery, even when it starts with a banned verb; how to
  exempt such a name; how to pass a handler such as a fetch handler without a lint failure; and how
  to write the help text the assistant reads for an operation. Load it beside code-style before you
  write, review or rename TypeScript in nixie, including an operation's help text."
metadata:
  kind: rule-set
---

# nixie code style

## Departures

- Keep the name of a method that a library calls by that name, such as `executeQuery`, which a
  database driver calls on its connection. Keep it even when it starts with a verb that you may not
  use under the "Function names" section of the `code-style` skill, such as `execute`, because the
  library never calls a renamed method. When the `zgeoff/function-verb` lint rule rejects a kept
  name, exempt it as [The function-verb lint rule](#the-function-verb-lint-rule) says.

## The function-verb lint rule

- When the `zgeoff/function-verb` lint rule rejects the name of a method that a library calls, add
  that exact name to the `exemptNames` array under `zgeoff/function-verb` in
  [`.oxlintrc.json`](../../../.oxlintrc.json), in the commit that adds the method. For a handler you
  pass under a key such as `fetch`, follow the next rule instead. The array matches exact names, so
  your own helper `executeQueryBatch` still fails. Name a helper with a verb that code-style allows.
- When a library takes a handler under a key it names, such as `fetch` on Bun's server or on oRPC's
  `RPCLink`, declare the handler as a named function and pass it by name: `fetch: answerRequest`,
  where `function answerRequest` is declared in the same file. The lint rule takes the name of an
  arrow function or a method shorthand from its key. So `fetch: (request) => ...` counts as a
  function named `fetch`, and fails, because code-style bans `fetch` as a leading verb. Never add
  `fetch` to `exemptNames`: the rule would then skip every function named `fetch`.

## Operation help text

Follow `references/tool-descriptions.md` in the code-style skill for each operation's `help` text.
The assistant reads it, beside a signature built from the operation's schemas, when it calls
`describe` on a feature.

- Speak to the assistant as "you". Leave out the assistant's configured name and third-person
  pronouns such as "she" or "it", because each deployment sets them.
- Keep the amounts in the text of an operation or a field whose job is money, such as a purchase's
  budget. The shared reference's rule against cost covers what a call costs, and never what the
  assistant buys or a limit it sets.
- Write the help text in the order the code-style reference gives: what the operation does and
  returns, when to use it, the operation to use instead, then its limits. This invented operation
  shows the order:

  ```text
  Marks a book on the shelf as lent, and returns how many books are still at home. Use it when
  someone borrows a book. To mark a book as back, use shelf.return. A book the shelf already shows
  as lent can't be marked again.
  ```
