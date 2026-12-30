# code

The model can run a short program in a sandbox with no network, and read its output and the files it
wrote. nixie destroys the sandbox when the call returns. The user sees the result in the reply, and
each file that the model sends, as the [files map](feature-files.md) says.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- run: the model's call returns the program's exit code, its output and its files.
- failing-run: a program that fails returns its exit code and its error output, and the turn goes
  on.
- picture: the model sees the first pictures that a program drew, with no call of its own to look.
- names: a file whose name is in a broken encoding is left out and counted, and the rest of the
  result stays.
- card: when a rule asks before a code run, the card names its sandbox, network, credentials and
  input files. The closed part "What nixie will run" opens to show the program.
- activity: the code run's row on the "Activity" page opens to show the program, then what it
  printed.
- forget: forget a file on the [Files page](feature-files.md). You can still open its code run.
  Press "Forget run" and confirm. Check that the other files from the run stay.
- forgotten-input: forget a file that a program read. Check that you can still read the output and
  open the files it wrote.
- skill: a program reads the files of each skill that the call names, under `/skills/`. nixie
  refuses a skill that isn't on the list of the thread that asks, such as one that the user switched
  off.
- note: a program reads a note that the call names, as a file of its current text.
- page: a program reads a fetched page. nixie refuses a page that isn't stored any more, such as one
  that the user's "Start fresh" removed.
- script: the model runs a program from a script.

## How a user reaches it

- Ask in the conversation for something a program works out.

## How to drive it

Start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker. Queue a reply that runs a
program, and send a message as the [chat map](feature-chat.md) says. Read the turn's calls, and what
the program printed in the input of the next model request:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"echo $((6 * 7)) herons"}' --text 'I counted the herons.'
bun verify browser snapshot --until-text 'I counted the herons.'
bun verify conversation turn
bun verify model received --text '42 herons'
```

To run the same program from a script, queue this reply instead of the direct call above. Send
another message and check the output in `bun verify model input`.

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"execute","input":{"code":"return nixie.code.run({ language: \"bash\", program: \"echo $((6 * 7)) herons\" })"}}]}' --text 'I ran the script.'
```

Set a reminder as the [reminders map](feature-reminders.md) describes. Queue the `execute` call
below to test destructuring `reminders` from `nixie`. Send a new message. Look for the reminder in
the script result in `bun verify model input`.

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"execute","input":{"code":"const { reminders } = nixie; return await reminders.list()"}}]}' --text 'I checked the reminders.'
```

To check that the model sees a picture, queue the image of the [files map](feature-files.md) without
its `send`. Then find the picture beside the result in the input of the turn's next model request:

```wringer
bun verify model input
```

To check a forgotten input, have one program [write and send a file](feature-files.md). Have a
second program read the file and write one of its own. Forget the first file on the Files page.
Check that the second file stays. Open the Activity page with `bun verify browser goto /activity`
and run `bun verify browser snapshot`. Both code runs can have the same label. Open the newer code
run with `bun verify browser click --ref <ref>`. Check that you can still read its output.

To check a fetched page as an input, fetch one as the [web map](feature-web.md) says, and take the
page's ID from `model input`. Queue a program that reads the page, and send a message:

```wringer
bun verify action script-reply --tool-calls '{"calls":[{"name":"code_run","input":{"language":"bash","program":"head -n 3 page.txt","files":[{"path":"page.txt","pageID":"<page_id>"}]}}]}' --text 'I read the page in a program.'
bun verify browser snapshot --until-text 'I read the page in a program.'
bun verify model input
```

Then open "Options" in the conversation, press "Start fresh", queue the same program with other
words in `--text`, and send another message. Expect
`No page stored for you has the ID given for page.txt.` in the result that `model input` prints.

To check a skill, save `kites` as the [skills map](feature-skills.md) says. Queue a program that
reads it, and send a message:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"cat /skills/kites/SKILL.md","skills":["kites"]}' --text 'I read the kite skill.'
bun verify browser snapshot --until-text 'I read the kite skill.'
bun verify model input
```

Then switch the skill off on `/skills`. Queue the same program with other words in `--text`, and
send another message. Expect `No skill kites is on your skill list.` in the result that
`model input` prints.

To check a note, have the assistant write one, as the [notebook map](feature-notebook.md) says. Take
the note's short ID from its page, queue a program that reads the note, and send a message. Then
read what the program printed with `bun verify model input`:

`bun verify action script-reply --tool-calls '{"calls":[{"name":"code_run","input":{"language":"bash","program":"cat note.md","files":[{"path":"note.md","noteID":"<note ID>"}]}}]}' --text 'I read the note.'`

To check a program that fails, end it with `exit 3`, and read the exit code with
`bun verify model input`.

To check the card, write a rule that asks before `code.run`, as the [rules map](feature-rules.md)
says. Queue the program, then one more plain reply for the turn that your answer starts, and send a
message. Open the card and run the program.

```wringer
bun verify browser goto /approvals
bun verify browser click --role button --name 'Run a bash program in a sandbox with no network'
bun verify browser click --text 'What nixie will run'
bun verify browser snapshot --until-text 'herons'
bun verify browser click --role button --name 'Run program'
bun verify browser snapshot --until-text 'nixie ran it'
```

Open "Activity" and find the output from the same code run.

```wringer
bun verify browser goto /activity
bun verify browser click --role button --name '▸ Run a bash program in a sandbox with no network → done'
bun verify browser snapshot --until-text '42 herons'
```

## Gotchas

- The test image holds bash and Bun, so use `bash`, `javascript` or `typescript`. A `python` program
  fails, because the image has no Python.
- Run `up --restart` once you have checked the card, because the rule makes every later code run
  wait for an answer.
- Without `NIXIE_VERIFY_CODE=1`, nixie has no code tool, and the scripted call fails.
