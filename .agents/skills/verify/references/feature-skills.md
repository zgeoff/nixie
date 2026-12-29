# skills

Give the assistant a skill to read before it does work that matches the instructions. The user and
the assistant can edit, retire or restore the same skill and share its history.

## Sub-features

- list: check each skill's version and "On" or "Off" switch at `/skills`. Tick "Show retired skills"
  to include retired skills.
- add: press "Add a skill" and paste the files. If the skill already exists, nixie asks before
  replacing its files. Can't be driven: "Take it from a folder" opens the browser's own file picker.
- page: open a skill to see its files, history and the buttons "Retire", "Bring back" and "Forget".
  The user can edit a skill the assistant wrote.
- history: open "History" to check who made each change. Press "View" to see what changed from the
  preceding version.
- notice: in the conversation, look for a notice after the assistant saves or brings back a skill
  under a rule. Press "Undo" after an edit to restore the preceding files. Undo after adding a skill
  retires it. Undo after bringing back a retired skill retires it again with the same files.
- card: the user reads on the card of a waiting edit what it replaces, and can change the
  replacement.
- cover: a skill that names tools in its header shows itself before the first call of one of them.
- task: a task can read the skills you name when you create it. Save the skill `kites` first. In the
  [tasks map](feature-tasks.md) example, add `"skills":["kites"]` to the `tasks_create` input in
  `--tool-calls`.

## How a user reaches it

- Open "Skills" in the main navigation, then a skill's name.
- The assistant saves a skill during a turn, as the [chat map](feature-chat.md) says. Press "Open
  the skill" in its notice to reach the page.

## How to drive it

Queue a reply that writes a skill, and send a message as the [chat map](feature-chat.md) says. Queue
one that edits it, and send another. Open the notice of the edit and press "Undo" to restore the
preceding text:

```wringer
bun verify action script-reply --skill-write '{"name":"kites","description":"Picks a kite for the wind.","text":"Check the wind before you pick a kite."}' --text 'I saved how to pick a kite.'
bun verify action script-reply --skill-edit '{"name":"kites","find":"the wind before","replace":"the gusts before"}' --text 'I changed the kite skill.'
bun verify browser snapshot --until-text 'a new version of the skill kites'
```

To undo the first version of a skill, press "Undo" on its first notice before editing it. Find the
retired skill under "Show retired skills".

To check the shared history, open the skill the assistant wrote. Press "Edit", change the text and
press "Save". Ask the assistant to edit it again, then open "History" to see who made each change.

To check whether the model gets the skill text as instructions, queue a reply with
`--skill-read '{"names":["kites"]}'` and send a message. Look for the text in `model input`. Turn
the skill off, start fresh and queue the same read again. Check that nixie refuses the read.

To hold an edit for the user, save the rule `allow-skills` without `skills.edit` in its `effects`,
as the [rules map](feature-rules.md) says. Queue an edit, send a message, and open `/approvals`.
Press "Edit" on the card, change "Replace it with", and press "Approve". The conversation shows no
line for it. Queue `--skill-retire <name>` and send a message to check that the assistant can retire
a skill the user edited. Find it with "Show retired skills".

## Gotchas

- Use the switch to turn a skill that comes with nixie on or off. The user and the assistant cannot
  edit or retire it.
- Start `SKILL.md` with its name and description between `---` lines. nixie saves nothing without
  them, and lists what to fix.
- The approval of a held edit starts a turn, so queue its reply before you press "Approve".
