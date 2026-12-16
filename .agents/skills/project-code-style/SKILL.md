---
name: project-code-style
description:
  "nixie's code-style rules beside the shared ones: how to keep the name of a method that a library
  calls by name, such as Kysely's executeQuery, even when it starts with a banned verb; how to
  exempt such a name; how to pass a handler such as a fetch handler without a lint failure; and how
  to write the description the assistant reads for a tool. Load it beside code-style before you
  write, review or rename TypeScript in nixie, including a tool's description."
metadata:
  kind: rule-set
---

# nixie code style

## Departures

- Keep the name of a method that a library calls by that name, such as `executeQuery`, which Kysely
  calls on a database connection. Keep it even when it starts with a verb that you may not use under
  the "Function names" section of the `code-style` skill, such as `execute`, because the library
  never calls a renamed method. When the `zgeoff/function-verb` lint rule rejects a kept name,
  exempt it as [The function-verb lint rule](#the-function-verb-lint-rule) says.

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

## Tool descriptions

Follow `references/tool-descriptions.md` in the code-style skill, and these rules for nixie's own
tools. The assistant, the model nixie runs, reads every loaded tool's description on each turn.

- When a tool passes text or an action on to a session or a person, describe what it does, and leave
  out who the text or the action comes from. When a description contains "typed by the user", the
  assistant doubts that it may use the tool. When one contains "your own instruction", the assistant
  wonders why it needs to know where the text came from. For a tool that steers a session, say what
  the tool tells the session:

  ```diff
  - Types text into a coding task's session and presses Enter, as a line typed by the user.
  + Tells a coding task's session what to work on next.
  ```

- Speak to the assistant as "you". Leave out the assistant's configured name and third-person
  pronouns such as "she" or "it", because each deployment sets them.
- Write how to use a result in the description or an input field, because the assistant sees a
  tool's description and input schema and never its output schema. Say there how to get the next
  page, or which tool opens an image the result points at.
- Write a description in the order the code-style reference gives: what the tool does and returns,
  when to use it, the tool to use instead, then its limits. This invented tool shows the order:

  ```text
  Marks a book on the shelf as lent, and returns how many books are still at home.
  Use it when you hear a book was lent a book to someone. To mark a book as back, use
  shelf.return. A book the shelf already shows as lent can't be marked again.
  ```

- Describe memory, self-notes included, as what informs the assistant and can steer how it acts, so
  the assistant acts on what it remembers as well as quoting it:

  ```diff
  - Returns stored memory items that match the query.
  + Recalls what you know about the topic, your self-notes included. Let it inform your answer and how you act.
  ```
