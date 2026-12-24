# rules

nixie decides by rules which of the assistant's calls go ahead, which wait for the user and which
never happen. The user changes a rule on its page, and approves a mandate, a set of allow rules that
lasts until a time.

## Sub-features

- list: `/rules` lists each rule that isn't retired.
- test: the user tests a call on a rule's page, and sees what the draft would rule on it.
- save: the user saves a draft, with a passkey when it gives nixie more freedom.
- mandate: the user approves a mandate with a passkey, and its rules join the list as "mandate
  rule".

## How a user reaches it

- Open "Rules" in the main navigation, then a rule's name.
- Ask in the conversation for a mandate, then open "Approvals".

## How to drive it

Test a call on a rule's draft:

```wringer
bun verify browser goto /rules
bun verify browser click --role link --name 'allow-skills'
bun verify browser type --role textbox --name Operation --value 'skills.edit'
bun verify browser click --role button --name Test
bun verify browser snapshot --until-text 'Test result'
```

Save a draft that takes away the right to retire a skill. To check a save that takes a passkey, put
`"skills.retire"` back in `effects`, and save again:

```wringer
bun verify browser type --role textbox --name Draft --value '{ "name": "allow-skills", "ruling": "allow", "effects": ["skills.write", "skills.edit"], "impact": { "destinations": "none" }, "note": "Writing a skill never asks." }'
bun verify browser click --role button --name Save
bun verify browser snapshot --until-text 'Saved as version'
```

Queue a mandate whose rule holds a condition, and the reply for the turn that your answer starts.
Send a message as the [chat map](feature-chat.md) says, then press "Approve" on `/approvals`:

```wringer
bun verify action script-reply --rule-condition '{"title":"User facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user."}' --text 'The mandate waits for your approval.'
bun verify action script-reply --text 'The mandate is on.'
```

To check the condition, test `memory.remember` on the page of the rule "mandate rule", with
`{"text":"The user keeps bees.","subject":"owner"}` in "Input, as a JSON object".

## Gotchas

- Add a passkey, as the [sign-in map](feature-sign-in.md) says, before you give nixie more freedom
  or approve a mandate. While nixie holds none, either opens the dialog "Add a passkey".
- A saved change lasts until `up --restart`.
- Another rule can still allow a call after you change one. Read the names of the rules that matched
  in the test's answer.
