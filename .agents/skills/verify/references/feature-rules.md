# rules

nixie decides by rules which of the assistant's calls run without asking, which wait for the user,
and which never run. The rules page lists each rule, and the user changes one there. The assistant
can propose a mandate, a set of allow rules that lasts until a time, by default the next midnight.
Each of its rules can hold a condition, a `cel` expression with a note: the rule matches a call only
when the condition holds. The user starts a mandate from its approval card.

## Sub-features

- list: `/rules` lists each rule that isn't retired, with its name, its ID, its ruling, its version
  and when it changed. "Show retired rules" adds the retired ones.
- rule-page: a rule's page shows the rule as JSON, the textbox "Draft", the region "Test the draft",
  the button "Save", and its "History".
- test: "Test" says what the draft would rule on a call you describe.
- save: "Save" writes a new version at once.
- proposal-card: the approvals page shows a mandate with its title, its end and each rule in plain
  words. A rule's condition and note have lines of their own.
- mandate-rules: once the user approves a mandate, its rules are on the rules page under its title.
  They stay there after the mandate ends, and match no call.

## How a user reaches it

- Open "Rules" in the main navigation, then a rule's name.
- The model proposes a mandate in a turn of the conversation. Open "Approvals", and press "Approve".

## How to drive it

Open a rule, and test its draft on a call:

```wringer
bun verify browser goto /rules
bun verify browser click --role link --name 'allow-notebook'
bun verify browser snapshot --until-text 'Test the draft'
bun verify browser type --role textbox --name Operation --value 'notebook.link'
bun verify browser click --role button --name Test
bun verify browser snapshot --until-text 'Test result'
```

Change the draft so the rule no longer allows retiring a note, save it, and read the new version:

```wringer
bun verify browser type --role textbox --name Draft --value '{ "name": "allow-notebook", "ruling": "allow", "effects": ["notebook.link"], "impact": { "destinations": "none" }, "note": "Linking a note never asks." }'
bun verify browser click --role button --name Save
bun verify browser snapshot --until-text 'Saved as version 2.'
```

To check a mandate, queue a reply that proposes one with a conditional rule for `memory.remember`,
and the reply for the turn that your answer starts:

```wringer
bun verify action script-reply --rule-condition '{"title":"User facts","cel":"args.subject == \"owner\"","note":"Only for facts about the user."}' --text 'The mandate waits for your approval.'
bun verify action script-reply --text 'The mandate is on.'
```

Send a message as the [chat map](feature-chat.md) says, then approve the mandate:

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name Approve
bun verify browser goto /rules
bun verify browser snapshot --until-text 'User facts'
```

A memory write needs no mandate: a starter rule allows it, so a scripted memory call can't show the
condition acting. Open the mandate's rule and test a call on it instead. Read in the answer which
rules matched. Then change `subject` to `shared`, and test again:

```wringer
bun verify browser click --role link --name 'User facts'
bun verify browser snapshot --until-text 'Test the draft'
bun verify browser type --role textbox --name Operation --value 'memory.remember'
bun verify browser type --role textbox --name 'Input, as a JSON object' --value '{"text":"The user keeps bees.","subject":"owner"}'
bun verify browser click --role button --name Test
bun verify browser snapshot --until-text 'Test result'
```

To see the mandate end, run `bun verify action advance-clock --minutes 1440`, and test the call
again.

## Gotchas

- A saved change lasts until `up --restart`, so run it before you check another feature.
- nixie can still allow a call after you change its rule, when another rule allows it. Read in the
  test's answer which rules matched.
