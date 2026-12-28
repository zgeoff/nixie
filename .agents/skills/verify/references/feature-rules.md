# rules

nixie decides by rules which of the assistant's calls go ahead, which wait for the user and which
never happen. The user writes a rule in a form, tests it on a call, and gives nixie more freedom for
a while with a mandate, a set of allow rules that ends by itself.

## Sub-features

- list: `/rules` shows the mandates in force, then each rule in words. The user can show the retired
  rules too.
- form: the user writes a rule at `/rules/new`, or changes one on its page.
- test: the user tests a call beside the form, and sees what the draft would rule on it.
- save: the user saves a rule, with a passkey when it gives nixie more freedom.
- retire: the user retires, restores or forgets a rule on its page.
- mandate: the user starts a mandate on `/rules` and ends it there, or approves one that the
  assistant proposed. Its rules show under the mandate.
- proposal: the assistant proposes a lasting rule, which waits on a card.
- suggestion: after 3 approvals of the same kind, nixie suggests a rule in Approvals. The user can
  change it in the form on its card.
- task-rules: when a new task starts later or is ongoing, nixie opens a card for the rules the task
  needs.
- lift: when the user writes a rule that allows an action and names it in full, nixie stops asking
  about that action, even when the action lets nixie do more. A rule that names the action but
  doesn't allow it never lets it go ahead unasked. A rule from the assistant never lifts that
  question.
- host: `nixie rules`, `nixie proposals` and `nixie mandates` list, answer and end the same things
  on the machine that runs nixie.

## How a user reaches it

- Open "Rules" in the main navigation, then "New rule", a rule's name or "Start a mandate".
- Ask in the conversation for a rule or a mandate, then answer the card there or in "Approvals".
- Run `nixie proposals list` on nixie's machine.

## How to drive it

Write a rule that lets the assistant forget a note without asking, and test it before you save. A
new rule opens on its own page once nixie has it. Untick "Can be undone", because a forget can't be,
and a starter rule allows a change that can:

```wringer
bun verify browser goto /rules/new
bun verify browser type --role textbox --name Name --value 'forget notes'
bun verify browser type --role textbox --name 'Actions, one a line, such as mail.send or mail.*' --value 'notebook.forget'
bun verify browser type --role textbox --name Operation --value 'notebook.forget'
bun verify browser uncheck --role checkbox --name 'Can be undone'
bun verify browser click --role button --name Test
bun verify browser click --role button --name Save
```

To check the saved rule on a real call, have the model forget a note, as the
[approvals map](feature-approvals.md) says. To make the rule ask or refuse, choose the ruling with
the keyboard on the rule's page, and save again:

```wringer
bun verify browser press End --role combobox --name 'What nixie does'
bun verify browser click --role button --name Save
```

Start a mandate. It ends at the next midnight, or when you press "End now":

```wringer
bun verify browser goto /rules
bun verify browser click --role button --name 'Start a mandate'
bun verify browser type --role textbox --name Title --value 'Clear out the notebook'
bun verify browser type --role textbox --name 'Actions, one a line, such as mail.send or mail.*' --value 'notebook.forget'
bun verify browser click --role button --name 'Start the mandate'
bun verify browser click --role button --name 'End now'
```

Queue one of the first two replies, and send a message as the [chat map](feature-chat.md) says. The
first proposes a lasting rule. The second proposes a mandate whose rule holds a condition. Then
queue the last reply, for the turn that your answer starts. On the card in `/approvals`, press
"Apply the rule change" for the rule, or "Start the mandate" for the mandate:

```wringer
bun verify action script-reply --rule-write '{"name":"forget notes","ruling":"allow","effects":["notebook.forget"]}' --text 'The rule waits for your approval.'
bun verify action script-reply --rule-condition '{"title":"User facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user."}' --text 'The mandate waits for your approval.'
bun verify action script-reply --text 'It is on.'
```

To check the condition, open the rule under its mandate, and test `memory.remember` with
`{"text":"The user keeps bees.","subject":"owner"}` in "Input, as a JSON object".

To run a host command on `local`, take `cli` and `db` from `data.endpoints` of `bun verify status`,
and run `bun verify exec -- env NIXIE_DATA_PATH=<db> bun <cli> rules list`. Run the others the same
way, with these words in place of `rules list`:

- `proposals list` shows the cards that wait, each with its `shortID`.
- `proposals approve <shortID>` or `proposals reject <shortID> --reason '<text>'` answers a card.
  Queue a reply first, for the turn that the answer starts.
- `mandates list` shows the mandates in force, and `mandates end <mandate>` ends one.

To open a card that gives a task its rules, queue the reply below and send a message. The card pops
up in the conversation, and waits in `/approvals` too. Press "Let the task run without asking" on
it, then "Undo" on the same card to take the rules back:

```wringer
bun verify action script-reply --task '{"name":"Tidy notes","brief":"Forget the old ones.","reply":"Tidied.","ongoing":true,"actions":["notebook_forget"]}' --text 'The offer waits for your approval.'
```

To lift that question, write a rule at `/rules/new` that allows `rules.grant`, then queue the task
again. The task gets its rules at once, and no card opens. Save the rule yourself: when the
assistant proposes the same rule and the user approves it, the next task still opens a card.

To get a suggestion, take `tasks.create` out of the actions of `allow-tasks`. Approve 3 tasks, one
at a time, as the [approvals map](feature-approvals.md) says. Then press "Edit" on the card "Allow
this from now on?".

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you give nixie more freedom
  or approve a mandate. While nixie holds none, either opens the dialog "Add a passkey".
- A saved change lasts until `up --restart`.
- After you change a rule, nixie can still allow a call because of another rule. In the test's
  answer, read the names of the rules that matched.
- The assistant's own forget of a note never counts towards a suggestion, because its card offers no
  "Remember a permission".
