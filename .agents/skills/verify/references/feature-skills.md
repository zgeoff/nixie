# skills

A skill is a set of instructions that the assistant reads before work that matches it. The assistant
and the user both write skills. The user changes a skill on its page, switches it off, and undoes a
change. When both have a skill of one name, the assistant's stands in for the user's.

## Sub-features

- list: `/skills` shows each skill with whose it is, its version and the switch "On" or "Off". "Show
  retired skills" adds the retired ones.
- add: "Add a skill" takes a pasted file, and asks before it replaces a skill. Can't be driven:
  "Take it from a folder" opens the browser's own file picker.
- page: a skill's page has its files to edit, its history, and the buttons "Undo the last change",
  "Retire", "Bring back" and "Forget".
- history: "View" shows the words a version changed, and "Compare with your skill" shows how that
  version differs from the user's skill.
- notice: the conversation shows a line for each version that a rule let the assistant save. "View"
  opens it, with "Undo" and "Put yours back" or "Remove the skill".
- card: the user reads on the card of a waiting edit whether its text replaces a passage or adds
  one.
- task: a task that names its skills. Can't be driven: nothing in the app names a task's skills.

## How a user reaches it

- Open "Skills" in the main navigation, then a skill's name.
- The assistant saves a skill during a turn, as the [chat map](feature-chat.md) says. Press "Open
  the skill" in its notice to reach the page.

## How to drive it

Queue a reply that writes a skill, and send a message as the [chat map](feature-chat.md) says. Queue
one that edits it, and send another. Then open the notice of the edit:

```wringer
bun verify action script-reply --skill-write '{"name":"kites","description":"Picks a kite for the wind.","text":"Check the wind before you pick a kite."}' --text 'I saved how to pick a kite.'
bun verify action script-reply --skill-edit '{"name":"kites","find":"the wind before","replace":"the gusts before"}' --text 'I changed the kite skill.'
bun verify browser snapshot --until-text 'a new version of the skill kites'
```

Open the skill's page:

```wringer
bun verify browser goto /skills
bun verify browser click --role link --name kites
bun verify browser snapshot --until-text 'History'
```

A skill's file has several lines, so type it with `$'…'`, where `\n` starts a line:
`browser type --role textbox --name 'Text of SKILL.md' --value=$'---\nname: kites\ndescription: Picks a kite.\n---\nCheck the tide table.\n'`.
Press "Save", and wait for "Saved as version".

To check that a new conversation uses the result, press "Start fresh" on `/`. Queue a reply with
`--skill-read '{"names":["kites"]}'`, send a message, and read what the model got with
`model input`. To check the switch, turn the skill off first, and the model's read finds no skill.

To hold an edit for the user, save the rule `allow-skills` without `skills.edit` in its `effects`,
as the [rules map](feature-rules.md) says. Queue an edit, send a message, and answer its card as the
[approvals map](feature-approvals.md) says. The user can change the text on the card first.

To have the assistant retire a skill, queue `--skill-retire <name>`. nixie refuses when the skill
holds words of the user's.

## Gotchas

- Each skill has its own ID in its page's address. When the assistant's skill stands in for the
  user's, both links have the same name, so click by ref.
- Start `SKILL.md` with its name and description between `---` lines. nixie saves nothing without
  them, and lists what to fix.
