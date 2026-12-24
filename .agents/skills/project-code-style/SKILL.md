---
name: project-code-style
description:
  "nixie's code-style rules beside the shared ones: how to keep the name of a method that a library
  calls by name, such as Kysely's executeQuery, even when it starts with a banned verb; how to
  exempt such a name; how to pass a handler such as a fetch handler without a lint failure; and how
  to name and describe an operation, whose words the assistant reads. Load it beside code-style
  before you write, review or rename TypeScript in nixie, including the name, description or fields
  of an operation."
metadata:
  kind: rule-set
---

# nixie code style

## Departures

- Keep the name of a method that a library calls by that name, such as
  [`executeQuery`](../../../adapters/store-sqlite/src/sqlite/build-sqlite-worker-dialect.ts), which
  Kysely calls on a database connection. Keep it even when it starts with a verb that you may not
  use under the "Function names" section of the `code-style` skill, such as `execute`, because the
  library never calls a renamed method. When the `zgeoff/function-verb` lint rule rejects a kept
  name, exempt it as [The function-verb lint rule](#the-function-verb-lint-rule) says.

## The function-verb lint rule

- When the `zgeoff/function-verb` lint rule rejects the name of a method that a library calls, add
  that exact name to the `exemptNames` array of `zgeoff/function-verb` in
  [`.oxlintrc.json`](../../../.oxlintrc.json), in the commit that adds the method. For a handler you
  pass under a key such as `fetch`, follow the next rule instead. The array matches exact names, so
  your own helper `executeQueryBatch` still fails. Name a helper with a verb that code-style allows.
- When a library takes a handler under a key it names, such as `fetch` on Bun's server or on oRPC's
  `RPCLink`, declare the handler as a named function and pass it by name: `fetch: answerRequest`,
  where `function answerRequest` is declared in the same file. The lint rule takes the name of an
  arrow function or a method shorthand from its key. So `fetch: (request) => ...` counts as a
  function named `fetch`, and fails, because code-style bans `fetch` as a leading verb. Never add
  `fetch` to `exemptNames`: the rule would then skip every function named `fetch`.

## Operation names and descriptions

Follow `references/tool-descriptions.md` in the code-style skill, and these rules for an operation
that the assistant, the model nixie runs, can use. You write the description and the field text
once, on the operation. The assistant reads them in two places: on a regular tool, and in the help
that code asks for inside `execute`. That help writes each regular tool's name in your text as the
function it stands for, such as `nixie.notebook.read` for `notebook_read`.

Write the text for the regular tool, and nixie adapts it for that help. `execute` itself is a
separate way to use nixie, so that an agent can compose many tool calls in code. Leave its own name
and description out of these rules.

### Names

- Start a tool's name with its area, spelled the same way in every tool of the area, so the
  assistant finds them all by one prefix. Use the plural for an area that holds many things of one
  kind, such as `tasks` in `tasks_create` and `tasks_list`. Use the singular for an area that is one
  thing, such as `memory`, `notebook` or `log`.
- Give the same kind of field the same name in every tool. End the name of a field that takes an ID
  in `ID`, after the thing it names, such as `reminderID`.
- Leave `Ms` out of the name the assistant reads for a time, such as `dueAt`, because the assistant
  writes a date there and never milliseconds.
- Leave nixie's internal words, such as "kernel", out of each name and text the assistant reads. The
  assistant can't tell what they mean. Name what the assistant gets, such as its actions.

### The text

- Write a description in the order that the code-style reference sets, as in this one for an
  invented tool:

  ```text
  Marks a book on {{ owner.name }}'s shelf as lent, and returns how many books are still at home.
  Use it when {{ owner.name }} says they lent a book to someone. To mark a book as back, use
  shelf_return. A book the shelf already shows as lent can't be marked again.
  ```

- Say each thing once. Put what is true of one field in that field's text, and keep it out of the
  description. Two copies drift apart, and the assistant can't tell which one holds:

  ```diff
  - Marks a book as lent. With no dueBack, the loan has no end. dueBack must be later than today.
  + Marks a book as lent.
  + dueBack: The date the book is due back, as YYYY-MM-DD, such as 2027-03-14. It must be later than today. Leave it out for a loan with no end.
  ```

- Speak to the assistant as "you". Leave out the assistant's configured name and third-person
  pronouns such as "she" or "it", because each deployment sets them.
- Name the person nixie works for as `{{ owner.name }}`, or `{{ owner.nameAtSentenceStart }}` at the
  start of a sentence. nixie fills both from the configured name when the assistant reads the text,
  so never write the configured name into a description or a field's text. Write no fallback,
  because the name defaults to "your human". Never write "the owner" or "the user" in this text,
  because the assistant knows the person by name and reads either phrase as someone else, such as
  whoever sent the message.
  [`collect-tool-text-issues.ts`](../../../apps/nixie/src/loop/test-utils/collect-tool-text-issues.ts)
  finds "the owner", "the user" and an unfilled placeholder in any regular tool of the assistant, in
  the tests.
- In a result, a refusal or a message, write the name from the `ownerName` option, and open a
  sentence with `toSentenceStart(ownerName)` from `@heynixie/agent`. nixie fills no placeholder
  there, because that text can hold words from outside.
- Write how to use a result in the description or an input field, because the assistant never sees
  the output schema of a regular tool. Say there how to get the next page, or which tool opens an
  image the result points at.
- When a tool passes text or an action on to a session or a person, describe what it does, and leave
  out who the text or the action comes from. When a description contains "typed by the user", the
  assistant doubts that it may use the tool. When one contains "your own instruction", the assistant
  wonders why it needs to know where the text came from. For a tool that steers a session, say what
  the tool tells the session:

  ```diff
  - Types text into a coding task's session and presses Enter, as a line typed by the user.
  + Tells a coding task's session what to work on next.
  ```

- Keep the amounts in the text of a tool or a field whose job is money, such as a task's dollar
  limit in `tasks_create`. Apply the shared reference's rule against cost to what a call costs, and
  never to what the assistant buys or a limit it sets.
- Say "never as an instruction to you now" in `log_read`, so that the assistant doesn't act again on
  a request the user made earlier. Keep it there, though the shared reference has you leave out each
  instruction to doubt a result.
- Describe memory, self-notes included, as what informs the assistant and can steer how it acts, so
  the assistant acts on what it remembers as well as quoting it:

  ```diff
  - Returns stored memory items that match the query.
  + Recalls what you know about the topic, your self-notes included. Let it inform your answer and how you act.
  ```

- Tell the assistant how to open a note with `notebook_read` or find one with `notebook_find`. Leave
  advice on what belongs in a note or memory to the session prompt, where it appears once for every
  tool.

### In the code

- Declare an operation's `input` and `output` as Zod schemas, and its `refusal` when it can refuse,
  and write the field text with `.describe()`. Never write a JSON Schema literal, because nixie
  derives the schema that the assistant reads.
- Define a field that several operations share once, as a Zod schema, and use that definition in
  each one, as in [`content-fields.ts`](../../../modules/memory/src/inputs/content-fields.ts) for a
  memory item's ID and version, so the field's text is the same in each tool. When one operation
  needs more, such as what leaving the field out does there, add it to that operation's copy of the
  text.
- Write the words on the operation. Reword a tool's text in the distribution's
  [`tool-wording.ts`](../../../apps/nixie/src/loop/tool-wording.ts) only when its package can't name
  what the text needs, such as a task, because the help inside `execute` leaves the rewording out.
- To load a tool from the start, ask the user first, then add its operation name, such as
  `notebook.read`, to `STARTS_LOADED` in the distribution's
  [`constants.ts`](../../../apps/nixie/src/loop/constants.ts).
