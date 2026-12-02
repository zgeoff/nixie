# chat-turn

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message.

The user can also drop an audio file into the message. nixie keeps its bytes under the message, and
the model listens to the file with the `audio.listen` tool, for the first question and for a
follow-up about the same file.

Run [sign-in-enrol](feature-sign-in-enrol.md) first, unless the browser is still signed in from an
earlier journey since `up` or `attach`. `up --restart` starts a browser with no sign-in.

On `local`, a scripted model answers in place of the real one. Queue its reply before you press
Send: with no reply queued, it fails the turn, and the reply never shows. When that happens, start
again at step 1.

## Journey

1. Record the next commands under this feature. On `preview`, skip the `action script-reply` line:
   the real model writes the reply.

   ```bash
   bun verify use --feature chat-turn
   bun verify action script-reply --text 'The heron left the pond at dawn.'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
   bun verify browser click --role button --name Send
   ```

3. On `preview`, skip this step. On `local`, wait for nixie to record the reply:

   ```bash
   bun verify conversation turn --message 'Where did the heron go?' --reply 'The heron left the pond at dawn.'
   ```

   Expect: exit 0. It waits up to 10 s for the message's record and a later reply's record, then
   fails with `check-failed`.

4. Read the page:

   ```bash
   bun verify browser snapshot
   ```

   On `preview`, take a snapshot every 5 s, for up to 60 s. When no reply shows by then, skip
   `done`, and report the missing reply with the last snapshot.

5. On `local`, drop an MP3 into the message box and ask about it. A journey browser cannot choose a
   file, so the test build's pages drop a 60 second MP3 named `harbour.mp3` onto the message box
   when the browser presses Control+Shift+Y. The scripted model names the file by the event ID that
   it reads beside the file's `<dropped-audio>` marker in its own input, so the call fails when the
   marker never reaches the model. The test build's listener stands in for the real one, and repeats
   the question it was asked:

   ```bash
   bun verify action listen-to-audio --question 'What is in this recording?' --text 'It holds the sound of a harbour.'
   bun verify browser goto /
   bun verify browser press Control+Shift+Y
   bun verify browser type --role textbox --name Message --value 'What is in this recording?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'What is in this recording?' --reply 'It holds the sound of a harbour.'
   bun verify action listen-to-audio --question 'And the second half?' --from 0:30 --to 1:00 --text 'The second half is quieter.'
   bun verify browser type --role textbox --name Message --value 'And what happens in the second half?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'And what happens in the second half?' --reply 'The second half is quieter.'
   bun verify browser snapshot --until-text 'The second half is quieter.'
   ```

   Expect: each command exits 0, and the snapshot after the press lists "harbour.mp3" as attached.
   On `preview`, skip this step.

6. Check that both `audio.listen` calls returned a result:

   ```bash
   bun verify db query "select json_extract(res.payload, '$.outcome') as outcome from records call join records res on json_extract(res.payload, '$.callID') = json_extract(call.payload, '$.callID') where call.kind = 'tool_called' and res.kind = 'tool_result' and json_extract(call.payload, '$.tool') = 'audio.listen' order by call.sequence"
   ```

   Expect: `data.rowCount` is 2, and both rows have `outcome` `result`. On `preview`, skip this
   step.

## End state

- On `local`, `conversation turn` exited 0.
- The snapshot's "Conversation" list ends with the message after "You", then the reply after
  "nixie": on `local`, "The heron left the pond at dawn.". A group with the turn's details can sit
  between them.
- On `local`, the snapshot lists an "Audio" list with "harbour.mp3 · 1:00" under the first audio
  message. The turn's details name each call, "listen: What is in this recording?" and "listen: And
  the second half?". The reply "The second half is quieter." ends the list.
- On `local`, step 6 found 2 `audio.listen` calls that both returned a result.
