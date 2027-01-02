# skills

Give the assistant a skill to read before it does work that matches the instructions. The user and
the assistant can edit, retire or restore the same skill and share its history.

## Sub-features

- list: check each skill's version and "On" or "Off" switch at `/skills`. Tick "Show retired skills"
  to include retired skills.
- add: press "Add a skill", then write the files in "Write a skill". Switch to "Import folder" and
  back, close the dialog and reopen it. Check your draft. When a skill already exists, nixie asks
  before replacing it. Can't be driven: "Choose folder" opens the browser's own file picker.
- page: open a skill to see its files and history. Open "Skill actions" to retire or forget it.
  Check the confirmation before you act. Use "Bring back" on a retired skill.
- history: open "History" to check who made each change. Press "View" to see what changed from the
  preceding version.
- notice: under the reply, press the counts, expand the tool calls and open the skill change. Check
  the rule that allowed it, the version and the changed files. When there is no matching reply,
  press "View" on the notice in the conversation. "Undo" restores the previous files after an edit.
  For a new or restored skill, "Undo" retires it.
- card: the user reads on the card of a waiting edit what it replaces, and can change the
  replacement.
- cover: a skill that names tools in its header shows itself before the first call of one of them.

## How a user reaches it

- Open "Skills" in Friends, then a skill's name.
- After the assistant saves a skill, open the change in the [conversation](feature-chat.md). Press
  "Open the skill" to reach its page.

## How to drive it

Queue a reply that writes a skill, and send a message as the [chat map](feature-chat.md) says. Queue
one that edits it, and send another. Open the edit and press "Undo" to restore the preceding text:

```wringer
bun verify action script-reply --skill-write '{"name":"kites","description":"Picks a kite for the wind.","text":"Check the wind before you pick a kite."}' --text 'I saved how to pick a kite.'
bun verify action script-reply --skill-edit '{"name":"kites","find":"the wind before","replace":"the gusts before"}' --text 'I changed the kite skill.'
```

To undo the first version before editing it, open that change and press "Undo". Find the retired
skill under "Show retired skills".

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
