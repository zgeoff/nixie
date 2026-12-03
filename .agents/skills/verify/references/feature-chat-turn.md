# chat-turn

The user types a message into the conversation page and presses Send. nixie records the message,
runs a turn of the model, records the reply, and shows the reply under the message.

The user can also drop an audio file into the message. nixie keeps its bytes under the message, and
the model listens to the file with the `audio.listen` tool, for the first question and for a
follow-up about the same file.

On `local`, a scripted model answers in place of the real one, and step 1 queues its reply. On
`preview`, the real model writes the reply, so the journey skips the lines that read the `local`
harness, and skips the audio steps 5 and 6.

## Journey

1. Sign the browser in, and on `local` queue the scripted reply:

   ```bash
   bun verify use --feature chat-turn
   bun verify sign-in
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify action script-reply --text 'The heron left the pond at dawn.' --expect-data '{"replies":1}'
   fi
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Where did the heron go?'
   bun verify browser click --role button --name Send
   ```

3. On `local`, wait up to 10 s for nixie to record the message and then the reply:

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify conversation turn --message 'Where did the heron go?' --reply 'The heron left the pond at dawn.'
   fi
   ```

4. Wait for the page to show the reply. On `preview`, the snapshot waits up to 60 s for the message
   and for the spinner "nixie is working" to go. On both targets, the bash test checks that a reply
   from "nixie" follows the message.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     S=$(bun verify browser snapshot --until-text 'Where did the heron go?' --until-text 'The heron left the pond at dawn.' --get snapshot)
     REPLY='strong \[ref=[a-z0-9]+\]: nixie.*paragraph \[ref=[a-z0-9]+\]: The heron left the pond at dawn\.'
   else
     S=$(bun verify browser snapshot --wait-ms 60000 --until-text 'Where did the heron go?' --until-no-text 'progressbar "nixie is working"' --get snapshot)
     REPLY='strong \[ref=[a-z0-9]+\]: nixie.*paragraph \[ref=[a-z0-9]+\]: [^[:space:]]'
   fi
   AFTER=${S##*'text: Where did the heron go?'}
   [[ $AFTER =~ $REPLY ]]
   bun verify judge 'The "Conversation" list ends with the message after "You", then a reply after "nixie".'
   ```

5. On `local`, drop an MP3 into the message box and ask about it, then ask a follow-up. A journey
   browser cannot choose a file, so the test build's pages drop a 60 second MP3 named `harbour.mp3`
   onto the message box when the browser presses Control+Shift+Y. The scripted model names the file
   by the event ID it reads beside the file's `<dropped-audio>` marker in its own input, so the call
   fails when the marker never reaches the model. Each audio turn waits up to 30 s, as the listen
   call can take longer than the default 10 s. The test build's listener repeats the question it was
   asked.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify action listen-to-audio --question 'What is in this recording?' --text 'It holds the sound of a harbour.'
     bun verify browser goto /
     bun verify browser press Control+Shift+Y
     bun verify browser snapshot --until-text 'harbour.mp3'
     bun verify browser type --role textbox --name Message --value 'What is in this recording?'
     bun verify browser click --role button --name Send
     bun verify conversation turn --message 'What is in this recording?' --reply 'It holds the sound of a harbour.' --wait-ms 30000
     bun verify action listen-to-audio --question 'And the second half?' --from 0:30 --to 1:00 --text 'The second half is quieter.'
     bun verify browser type --role textbox --name Message --value 'And what happens in the second half?'
     bun verify browser click --role button --name Send
     bun verify conversation turn --message 'And what happens in the second half?' --reply 'The second half is quieter.' --wait-ms 30000
     bun verify browser snapshot --until-text 'harbour.mp3 · 1:00' --until-text 'listen: What is in this recording?' --until-text 'listen: And the second half?' --until-text 'The second half is quieter.'
     bun verify judge 'An "Audio" list with "harbour.mp3 · 1:00" sits under the first audio message, and the reply "The second half is quieter." ends the "Conversation" list.'
   fi
   ```

6. On `local`, check that both `audio.listen` calls returned a result:

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify db query "select json_extract(res.payload, '$.outcome') as outcome from records call join records res on json_extract(res.payload, '$.callID') = json_extract(call.payload, '$.callID') where call.kind = 'tool_called' and res.kind = 'tool_result' and json_extract(call.payload, '$.tool') = 'audio.listen' order by call.sequence" --expect-data '{"rows":[{"outcome":"result"},{"outcome":"result"}]}'
   fi
   ```

## End state

- On `local`, each `conversation turn` passed.
- The snapshot of step 4 ends the "Conversation" list with the message after "You", then the reply
  after "nixie": on `local`, "The heron left the pond at dawn.". A group with the turn's details can
  sit between them.
- On `local`, the last snapshot, in step 5, lists an "Audio" list with "harbour.mp3 · 1:00" under
  the first audio message. The turn's details name each call, "listen: What is in this recording?"
  and "listen: And the second half?". The reply "The second half is quieter." ends the list.
- On `local`, step 6 found 2 `audio.listen` calls that both returned a result.
