# code

The model can run a short program in a sandbox with no network, and read its output and the files it
wrote. nixie destroys the sandbox when the call returns. The user sees the result in the reply, and
each file that the model sends, as the [files map](feature-files.md) says.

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
- forget: the user forgets a code run that wrote a file on the Files page, as the
  [files map](feature-files.md) says.
- note, page and skill inputs. Can't be driven: the app can't give a program any of them yet.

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

To check that the model sees a picture, queue the image of the [files map](feature-files.md) without
its `send`. Then find the picture beside the result in the input of the turn's next model request:

```wringer
bun verify model input
```

To check a program that fails, end it with `exit 3`, and read the exit code with
`bun verify model input`.

To check the card, open the rule `allow-log-export` and save a draft that asks before a code run, as
the [rules map](feature-rules.md) says:
`{ "name": "allow-log-export", "ruling": "ask", "effects": ["code.run"] }`. Queue the program, then
one more plain reply for the turn that your answer starts, and send a message. Open the program, run
it, and read the same code run on the activity page:

```wringer
bun verify browser goto /approvals
bun verify browser click --text 'What nixie will run'
bun verify browser snapshot --until-text 'herons'
bun verify browser click --role button --name 'Run program'
bun verify browser snapshot --until-text 'nixie ran it'
bun verify browser goto /activity
bun verify browser click --role button --name '▸ Run a bash program in a sandbox with no network → done'
bun verify browser snapshot --until-text '42 herons'
```

## Gotchas

- The test image holds bash and Bun, so use `bash`, `javascript` or `typescript`. A `python` program
  fails, because the image has no Python.
- Run `up --restart` after you change `allow-log-export`, or every later code run waits for an
  answer.
- Without `NIXIE_VERIFY_CODE=1`, nixie has no code tool, and the scripted call fails.
