# skill-tools

Contents: [Journey](#journey), [End state](#end-state).

A skill's `tools` field lists the tools it is for. The first time the model calls one of them in a
context, nixie refuses the call and puts the skill's body in the result, and the model makes the
call again. In this journey, the conversation and then a job run each call the time tool twice: you
check that the first call of each was refused with the skill's body and that the second ran.

Run this journey on `local` only. It needs a start with `NIXIE_VERIFY_SKILL_TOOLS=1`, which puts the
skill `tide-tables` in the definitions, with `time.now` in its `tools`, and a job named "Check the
tide". The job holds the skill and the time tool, keeps its session from one job run to the next,
and fires every 5 minutes.

Before you start, run `NIXIE_VERIFY_SKILL_TOOLS=1 bun verify up --restart` and `bun verify doctor`.
The restart starts a browser with no sign-in, so run [sign-in-enrol](feature-sign-in-enrol.md) next.

## Journey

1. Record the next commands under this feature, and script the conversation's reply, which calls the
   time tool first:

   ```bash
   bun verify use --feature skill-tools
   bun verify action script-reply --text 'It is noon.' --mcp-call '{"tool":"time.now","input":{}}'
   ```

   Expect: both commands exit 0, and `data.replies` is the number 2.

2. Send a message, and wait for the reply:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'What time is it?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'What time is it?' --reply 'It is noon.'
   ```

   Expect: each command exits 0.

3. Check that the refusal put the skill's body in front of the model:

   ```bash
   bun verify model input --contains 'Read the clock before the table'
   ```

   Expect: exit 0.

4. Script the next reply the same way, and send a second message in the same session:

   ```bash
   bun verify action script-reply --text 'It is still noon.' --mcp-call '{"tool":"time.now","input":{}}'
   bun verify browser type --role textbox --name Message --value 'And now?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'And now?' --reply 'It is still noon.'
   ```

   Expect: each command exits 0.

5. Read the outcome of each call of the time tool in the conversation:

   ```bash
   bun verify db query "select json_extract(result.payload, '$.outcome') as outcome from records result join records call on result.parent = call.sequence where result.kind = 'tool_result' and result.thread = 'conversation' and json_extract(call.payload, '$.tool') = 'time.now' order by result.sequence"
   ```

   Expect: exit 0, and 2 rows. The first has `outcome` `error`, the refusal, and the second has
   `outcome` `result`.

6. Script the job run's reply, and move the clock forward so the job fires:

   ```bash
   bun verify action script-reply --text 'High tide at noon.' --mcp-call '{"tool":"time.now","input":{}}'
   bun verify action advance-clock --minutes 5
   ```

   Expect: both commands exit 0.

7. Check that the job run ended. The `task` command checks once, with no wait.

   ```bash
   bun verify task --name 'Check the tide' --state waiting --record task.run_ended
   ```

   Expect: exit 0. On exit 1, the job run can still be in its turn, so follow this rule in place of
   the exit-1 row of [Exit codes](exit-codes.md): run the same command again, up to 5 times in all.
   After the fifth failure, skip `done`, and report the entry from `data.tasks`.

8. Check that the job run's refusal put the skill's body in front of the model:

   ```bash
   bun verify model input --contains 'Read the clock before the table'
   ```

   Expect: exit 0.

9. Script the next job run's reply, move the clock forward again, and check that it ended:

   ```bash
   bun verify action script-reply --text 'High tide at one.' --mcp-call '{"tool":"time.now","input":{}}'
   bun verify action advance-clock --minutes 5
   bun verify task --name 'Check the tide' --state waiting --record task.run_ended
   ```

   Expect: each command exits 0. On exit 1 from `task`, run it again, as in step 7.

10. Read the outcome of each call of the time tool in the job's task:

    ```bash
    bun verify db query "select json_extract(result.payload, '$.outcome') as outcome from records result join records call on result.parent = call.sequence where result.kind = 'tool_result' and result.thread = (select thread from records where kind = 'trigger.fired' order by sequence limit 1) and json_extract(call.payload, '$.tool') = 'time.now' order by result.sequence"
    ```

    Expect: exit 0, and 2 rows. The first has `outcome` `error`, the refusal in the first job run,
    and the second has `outcome` `result`, from the second job run in the same session.

## End state

The feature works when the conversation and the job each had their first call of the time tool
refused with the skill's body, and their next call ran:

- In step 3, the model's input after the conversation's refusal held the body of `tide-tables`.
- In step 5, the conversation's calls of `time.now` came out `error`, then `result`.
- In step 8, the model's input after the job run's refusal held the body of `tide-tables`.
- In step 10, the job's calls of `time.now` came out `error`, then `result`.

Once the end state matches, run `bun verify done`. When a command fails, follow its row in
[Exit codes](exit-codes.md). When a command exits 0 but the app differs from the end state, such as
a first call that came out `result`, or a second call that came out `error`, skip `done` and report
the feature with the `data` you got.
