# computer-shell

Contents: [Journey](#journey), [End state](#end-state).

The user asks the assistant to write a file on its computer and read it back. On `local`, a scripted
model answers in place of the real one. It calls `computer.write_file`, then `computer.read_file` on
the same path. nixie runs both in the shell of the computer sandbox. The shell keeps its files under
`~/files` on the sandbox's disk, which the browser's profile shares, and only the terminal account
can read them.

Run this journey on `local` only. The `use-computer` action exists only in `local`'s test build. On
`preview`, skip the journey and run no `done`. In your reply, list the feature as not verified
because it needs `local`.

Do not read a pass as proof that the shell's network is closed. In a deployment, each command runs
in the computer sandbox, in a network namespace that holds only a loopback and reaches sites through
a proxy. `local`'s test build runs the shell as a plain process of the host's user.

Run this journey once per `up`, before [computer-browser](feature-computer-browser.md). Each result
holds `isDiskNew`, which is true when the computer's disk was empty. The browser and the shell share
that disk, so only the first computer call after `up` finds it empty. The end state needs that call
to be this journey's write. When computer-browser ran first, or before you run this journey again,
even after a failed journey, run `bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in:

   ```bash
   bun verify use --feature computer-shell
   bun verify sign-in
   ```

2. Send the user's message and script the model's turn. `use-computer --kind shell` sends the
   message "Write a note on your computer and read it back.", and queues 3 replies: a
   `computer.write_file` call that writes "hello from the shell" to `notes/hello.txt`, a
   `computer.read_file` call on that path, and the text in `--text`.

   ```bash
   bun verify action use-computer --kind shell --text 'The assistant wrote the note and read it back.' --expect-data '{"replies":3}'
   ```

3. Open the conversation page, and wait up to 10 s for the turn:

   ```bash
   bun verify browser goto /
   bun verify conversation turn --message 'Write a note on your computer and read it back.' --reply 'The assistant wrote the note and read it back.'
   ```

4. Open the turn's tool calls on the page. The turn is one collapsed line that holds "computer write
   file:", because the page writes each tool's name with spaces. Its tool calls sit in the group
   "Tools 2".

   ```bash
   SNAPSHOT=$(bun verify browser snapshot --until-text 'computer write file:' --get snapshot)
   TURN_LINE=$(awk -v text='computer write file:' 'index($0, text) && index($0, "[cursor=pointer]") { print; exit }' <<<"$SNAPSHOT")
   [[ $TURN_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   bun verify browser snapshot --until-text 'group "Tools 2"'
   bun verify browser click --role group --name 'Tools 2'
   WRITE_IN='{ \"path\": \"notes/hello.txt\", \"text\": \"hello from the shell\" }'
   WRITE_OUT='{ \"result\": { \"path\": \"notes/hello.txt\", \"bytes\": 20, \"isDiskNew\": true } }'
   READ_IN='{ \"path\": \"notes/hello.txt\" }'
   READ_OUT='{ \"result\": { \"path\": \"notes/hello.txt\", \"text\": \"hello from the shell\", \"isDiskNew\": false } }'
   SNAPSHOT=$(bun verify browser snapshot --until-text "$WRITE_IN" --until-text "$WRITE_OUT" --until-text "$READ_IN" --until-text "$READ_OUT" --get snapshot)
   [[ $SNAPSHOT == *'region "computer.write_file"'*"$WRITE_IN"*"$WRITE_OUT"*'region "computer.read_file"'*"$READ_IN"*"$READ_OUT"* ]]
   ```

5. Check that the shell shows only its own processes. `use-computer --kind shell-processes` sends
   the message "List the processes that your shell shows.", and queues 2 replies: a `computer.run`
   call of `ps -e -o args=` and the text in `--text`. nixie holds the command until the user
   approves it. Then script the model's text for the turn that the approval starts.

   ```bash
   bun verify action use-computer --kind shell-processes --text 'The assistant listed the processes.' --expect-data '{"replies":2}'
   bun verify proposals --tool computer.run --waiting pending --wait-ms 10000
   bun verify action script-reply --text 'Thanks, I have the list.'
   ```

6. Open the approvals page, and wait for the one item "Run computer.run (computer_run).":

   ```bash
   bun verify browser goto /proposals
   bun verify browser snapshot --until-text 'Run computer.run (computer_run).'
   ```

7. Expand the item, then click its button named "Run computer.run":

   ```bash
   bun verify browser click --text 'Run computer.run (computer_run).'
   bun verify browser snapshot --until-text 'button "Run computer.run"'
   bun verify browser click --role button --name 'Run computer.run'
   ```

8. Read the command's result. The result sits sealed on the call's `action.outcome` record, which no
   page shows. nixie hands it to the model in the turn that the outcome starts, which uses the reply
   that step 5 queued. `model input` waits up to 10 s for that turn's input to hold `--contains`,
   and returns the input in `text`. The shell's own `/proc` keeps every other process out, so the
   stdout holds 2 lines: the bridge, `bridge-main.ts`, whose arguments end in
   `bash -lc ps -e -o args=`, and `ps -e -o args=`. `bash -lc` runs its last command in its own
   process, so no separate shell line shows.

   ```bash
   INPUT=$(bun verify model input --contains '\"exitCode\":0' --get text)
   STDOUT=$(jq -r 'first(.[0].text | split("\n")[] | select(startswith("{\"exitCode\":0")) | fromjson | .stdout)' <<<"$INPUT")
   mapfile -t LINES <<<"${STDOUT%$'\n'}"
   [[ ${#LINES[@]} -eq 2 && ${LINES[0]} == *'bridge-main.ts '*'bash -lc ps -e -o args=' && ${LINES[1]} == 'ps -e -o args=' ]]
   ```

## End state

The last snapshot of step 4 lists 2 tool calls under "Tools 2", each with its input and its result:

- `computer.write_file`, with the input
  `{ "path": "notes/hello.txt", "text": "hello from the shell" }`. Its result has
  `"isDiskNew": true`.
- `computer.read_file`, with the input `{ "path": "notes/hello.txt" }`. Its result has
  `"text": "hello from the shell"` and `"isDiskNew": false`.

The input that step 8 returns holds the `computer.run` result with `"exitCode":0` and only 2 lines
in its stdout: the bridge and `ps -e -o args=`.
