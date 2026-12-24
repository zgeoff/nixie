# rules

nixie decides by rules which of the assistant's calls go ahead, which wait for the user and which
never happen. The user writes a rule in a form, tests it on a call, and gives nixie more freedom for
a while with a mandate, a set of allow rules that ends by itself.

## Sub-features

- list: `/rules` shows each rule in words, when it last decided a call, and the mandates in force.
  The user can show the retired rules too.
- form: the user writes a rule at `/rules/new`, or changes one on its page.
- test: the user tests a call beside the form, and sees what the draft would rule on it.
- save: the user saves a rule, with a passkey when it gives nixie more freedom.
- retire: the user retires, restores or forgets a rule on its page.
- mandate: the user starts a mandate on `/rules` and ends it there, or approves one that the
  assistant proposed. Its rules show under the mandate.
- proposal: the assistant proposes a lasting rule, which waits in Approvals.
- suggestion: after 3 approvals of the same kind, nixie suggests a rule in Approvals. The user can
  change it in the form on its card.
- start-check: nixie doesn't start when a list of actions that always ask names one that no feature
  has. Can't be driven: only a change to the code can put a wrong name in a list.

## How a user reaches it

- Open "Rules" in the main navigation, then "New rule", a rule's name or "Start a mandate".
- Ask in the conversation for a rule or a mandate, then open "Approvals".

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
queue the last reply, for the turn that your answer starts, and press "Approve" on the card in
`/approvals`:

```wringer
bun verify action script-reply --rule-write '{"name":"forget notes","ruling":"allow","effects":["notebook.forget"]}' --text 'The rule waits for your approval.'
bun verify action script-reply --rule-condition '{"title":"User facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user."}' --text 'The mandate waits for your approval.'
bun verify action script-reply --text 'It is on.'
```

To check the condition, open the rule under its mandate, and test `memory.remember` with
`{"text":"The user keeps bees.","subject":"owner"}` in "Input, as a JSON object".

For a card that gives a task its rules, queue the reply below and send a message. The card opens by
itself. Press "Approve" on it in `/approvals`, then "Undo" on the same card to take the rules back:

```wringer
bun verify action script-reply --task '{"name":"Tidy notes","brief":"Forget the old ones.","reply":"Tidied.","ongoing":true,"actions":["notebook_forget"]}' --text 'The offer waits for your approval.'
```

For a suggestion, take `tasks.create` out of the actions of `allow-tasks`. Approve 3 tasks, one at a
time, as the [approvals map](feature-approvals.md) says. Then press "Edit" on the card "Allow this
from now on?".

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you give nixie more freedom
  or approve a mandate. While nixie holds none, either opens the dialog "Add a passkey".
- A saved change lasts until `up --restart`.
- Another rule can still allow a call after you change one. Read the names of the rules that matched
  in the test's answer.
- The assistant's own forget of a note never counts towards a suggestion, because its card offers no
  "Remember a permission".
