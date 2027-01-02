# rules

nixie decides by rules which of the assistant's calls go ahead, which wait for the user and which
never happen. The user writes a rule in a form, tests it on a call, and gives nixie more freedom for
a while with a mandate, a set of allow rules that ends by itself.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- list: check the mandates in force, then the standing rules in name order. Search by name, action
  or condition. Filter by decision or tick "Show retired rules". Open "Full rule" if the patterns
  are folded. Check the conditions and each pattern in its group.
- form: write a rule at `/rules/new`, or open a rule to edit it. Tick the agents it covers under
  "Agents". Check "Advanced settings" for any extra agent IDs.
- test: the user tests a call beside the form, and sees what the draft would rule on it.
- save: the user saves a rule, with a passkey when it gives nixie more freedom.
- retire: open a rule, press "Retire" or "Restore" and confirm. To erase every version, open "Rule
  actions" and choose "Forget".
- mandate: the user starts a mandate on `/rules` and ends it there, or approves one that the
  assistant proposed. Its rules show under the mandate.
- proposal: the assistant proposes a lasting rule, which waits on a card.
- suggestion: after 3 approvals of the same kind, nixie suggests a rule in Approvals. The user can
  change it in the form on its card.
- lift: when the user writes a rule that allows an action and names it in full, nixie stops asking
  about that action, even when the action lets nixie do more. A rule that names the action but
  doesn't allow it never lets it go ahead unasked. A rule from the assistant lifts that question
  once the user approves it.
- host: `nixie rules`, `nixie proposals` and `nixie mandates` list, answer and end the same things
  on the machine that runs nixie.

## How a user reaches it

- In Tinker, open "Rules". Choose "New rule", a rule's name or "Start a mandate".
- Ask in the conversation for a rule or a mandate, then answer the card there or in "Approvals".
- Run `nixie proposals list` on nixie's machine.

## How to drive it

In a rule or mandate, press "Find an action" and search by operation or effect. Tick an effect to
include every operation listed under it. Press "Close action list" and check the exact names in
"Actions". You can also enter patterns there, one per line. A blank Actions field can match any
action.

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

To write a rule for one agent, tick its name under "Agents" before you save:

```wringer
bun verify browser check --role checkbox --name 'the assistant'
```

The words on the rule's page then name the agent.

To check the refusal, queue a rule that names an ID no agent has, and send a message:

```wringer
bun verify action script-reply --rule-write '{"name":"no mail","ruling":"deny","effects":["mail.send"],"agents":["agn_9kx3"]}' --text 'Refused.'
```

To read why, open the counts below the reply and inspect the refused `rules.change` call.

When a thread proposes a mandate, nixie tells that thread when the mandate starts and ends. When you
start one from the "Rules" page, nixie tells no thread.

Open "Start a mandate". Limit each rule by action, place or another condition. A price alone won't
do. Use "Add a rule" for another rule and switch between rules with "Editing". Leave "Ends" blank
for the next midnight.

```wringer
bun verify browser goto /rules
bun verify browser click --role button --name 'Start a mandate'
bun verify browser type --role textbox --name Title --value 'Clear out the notebook'
bun verify browser type --role textbox --name 'Actions, one a line, such as mail.send or mail.*' --value 'notebook.forget'
bun verify browser click --role button --name 'Start the mandate'
```

To end it early, open the three dots beside the title. Choose "End now" and confirm with "End
mandate". Check "Other mandates" and any warning about rules still in force.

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

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you give nixie more freedom
  or approve a mandate. While nixie holds none, either opens the dialog "Add a passkey".
- A saved change lasts until `up --restart`.
- After you change a rule, nixie can still allow a call because of another rule. In the test's
  answer, read the names of the rules that matched.
- The assistant's own forget of a note never counts towards a suggestion, because its card offers no
  "Remember a permission".
