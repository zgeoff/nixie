# skills

A skill is a set of instructions that the assistant reads before work that matches it. The assistant
and the user both write skills, each their own. When both have a skill of one name, the assistant's
stands in front of the user's until the user retires it.

## Sub-features

- list: `/skills` shows each skill with whose it is, its version and the switch "On" or "Off". "Show
  retired skills" adds the retired ones.
- add: "Add a skill" takes a pasted file, and asks before it replaces the user's skill of that name.
  Can't be driven: "Take it from a folder" opens the browser's own file picker.
- page: a skill's page has its files, its history, and the buttons "Retire", "Bring back" and
  "Forget". The user edits their own skill in place. "Edit" on the assistant's skill saves one of
  the user's under the same name.
- history: "View" shows the words a version changed, and "Compare with your skill" shows how that
  version differs from the user's skill.
- notice: the conversation shows a line for each version that a rule let the assistant save or bring
  back. "View" opens all that differs from the user's version. "Undo" puts the user's version back,
  or removes a skill that only the assistant wrote.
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
one that edits it, and send another. Open the notice of the edit, and press "Undo". The skill then
leaves the list on `/skills`:

```wringer
bun verify action script-reply --skill-write '{"name":"kites","description":"Picks a kite for the wind.","text":"Check the wind before you pick a kite."}' --text 'I saved how to pick a kite.'
bun verify action script-reply --skill-edit '{"name":"kites","find":"the wind before","replace":"the gusts before"}' --text 'I changed the kite skill.'
bun verify browser snapshot --until-text 'a new version of the skill kites'
```

To see "Undo" put the user's version back, add a skill on `/skills`, and have the assistant edit
that one. A skill's file has several lines, so type it with `$'…'`, where `\n` starts a line:
`browser type --role textbox --name 'Text of SKILL.md' --value=$'---\nname: tides\ndescription: Reads a tide table.\n---\nRead the morning tide first.\n'`.
Fill in "Name" too, and press "Add the skill". Before the undo, `/skills` lists the skill twice, and
the user's says that the assistant's stands in for it.

Open the page of the assistant's skill, press "Edit", change the text and press "Save". The page
says which version it saved as the user's own, and still shows the assistant's text.

Turn the skill off with its switch, and forget the assistant's. The user's comes back, and is still
off. To check that a new conversation no longer lists it, press "Start fresh" on `/` and send a
message. Count the requests that hold the skill's description with `model received` before the next
message and after it.

To check what the model reads, queue a reply with `--skill-read '{"names":["tides"]}'`, send a
message, and read what the model got with `model input`. The read of a skill that is off is refused.

To hold an edit for the user, save the rule `allow-skills` without `skills.edit` in its `effects`,
as the [rules map](feature-rules.md) says. Queue an edit, send a message, and open `/approvals`.
Press "Edit" on the card, change "Replace it with", and press "Approve". The conversation shows no
line for it. Then queue `--skill-retire <name>`: nixie refuses, because the skill holds words of the
user's.

## Gotchas

- Each skill has its own ID in its page's address. When the assistant's skill stands in front of the
  user's, both links have the same name, so click by ref.
- Start `SKILL.md` with its name and description between `---` lines. nixie saves nothing without
  them, and lists what to fix.
- The approval of a held edit starts a turn, so queue its reply before you press "Approve".
