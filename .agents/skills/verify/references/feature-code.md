# code

The model can run a short program in a sandbox with no network, and read its output and the files it
wrote. nixie destroys the sandbox when the call returns. The user sees the result in the reply, and
each file that the model sends, as the [files map](feature-files.md) says.

## Sub-features

- run: the model's call returns the program's exit code, its output and its files.
- failing-run: a program that fails returns its exit code and its error output, and the turn goes
  on.
- card: when a rule asks before a code run, the card names its sandbox, network, credentials and
  input files. The closed part "What nixie will run" opens to show the program.
- activity: the code run's row on the "Activity" page opens to show the program, then what it
  printed.
- forget: when the user forgets a message that holds a file from a code run, nixie offers to forget
  the code run as well, with "Forget the code run" or "Keep the run".

## How a user reaches it

- Ask in the conversation for something a program works out.
- Press "Forget" on a message that a code run sent, then "Forget for good", then "Forget the code
  run".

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

To forget a code run, first queue one that sends a file, as the [files map](feature-files.md) says.
Read the code run's ID with the first query below, and its events in the log with
`db query "select kind, erased, payload is null as is_empty from events_log where subject_id = '<run ID>'"`.
Press "Forget" on the file's message by ref, forget the code run, and read its events once more:

```wringer
bun verify db query "select run_id from code_runs"
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'Forget the code run'
bun verify browser click --role button --name 'Forget the code run'
bun verify browser snapshot --until-text 'The code run is forgotten'
bun verify db query "select run_id from code_runs"
```

## Gotchas

- The test image holds bash and Bun, so use `bash`, `javascript` or `typescript`. A `python` program
  fails, because the image has no Python.
- Run `up --restart` after you change `allow-log-export`, or every later code run waits for an
  answer.
- Without `NIXIE_VERIFY_CODE=1`, nixie has no code tool, and the scripted call fails.
- The offer to forget the code run goes when you reload the page. Send another file to see it again.
