# call-hand-off

Contents: [Journey](#journey), [End state](#end-state).

A call is a live voice conversation. The speech layer talks to the user, and hands each question
that needs nixie to a turn on the call's own thread. The turn's reply goes back to the speech layer
as one answer. When no answer starts within `hold_after_ms` of a hand-off, nixie has the speech
layer say the holding line from `voice/lines.yaml`, "One moment.". When the call ends, a last turn
writes a summary, and nixie reports it to the conversation.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_CALLS=1 bun verify up` runs a test build of nixie with a scripted model,
  voice settings that price a call at 0.05 dollars a minute, and a fake speech layer in place of the
  provider. The `call-step` action plays the user and the provider on that layer.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Before you start:

- Run this journey last, after every other feature's journey, because it needs an `up` with
  `NIXIE_VERIFY_CALLS=1`.
- Run `NIXIE_VERIFY_CALLS=1 bun verify up --restart` and `bun verify doctor`.
- Run this journey once per `up`, because each step expects the first call since that `up`. To run
  it again, run the `up --restart` and `doctor` above first.

## Journey

1. Start the call, with no device. The speech layer holds one open session and has said or answered
   nothing.

   ```bash
   bun verify use --feature call-hand-off
   CALL_ID=$(bun verify action call-step --step start --expect-data '{"speech":[{"method":"open","text":null}]}' --get callID)
   [[ -n $CALL_ID && $CALL_ID != null ]]
   ```

2. Have the speech layer hand off one question. The model's reply to it waits.

   ```bash
   bun verify action call-step --step hand-off
   ```

3. Move the clock past the hold time. The step waits for the holding line. The speech layer holds
   the open session and one `say` of the holding line, and no answer.

   ```bash
   bun verify action call-step --step hold --expect-data '{"speech":[{"method":"open","text":null},{"method":"say","text":"One moment."}]}'
   ```

4. Release the reply. The speech layer gets exactly one answer, the reply, after the holding line.
   The step then has the speech layer play the answer through, which times the turn.

   ```bash
   bun verify action call-step --step release --expect-data '{"speech":[{"method":"open","text":null},{"method":"say","text":"One moment."},{"method":"answer","text":"You have two things today."}]}'
   ```

5. Hang the call up, then read the records of the call. The speech layer closes the session. The
   call's thread holds the small talk, the hand-off, the holding line, the turn's timing and the
   closing, and the conversation holds one report from the call's task. The timing holds no text.

   ```bash
   bun verify action call-step --step hang-up --expect-data '{"speech":[{"method":"open","text":null},{"method":"say","text":"One moment."},{"method":"answer","text":"You have two things today."},{"method":"close","text":null}]}'
   bun verify db query "select kind from records where kind like 'call.%' order by sequence" --expect-data '{"rows":[{"kind":"call.started"},{"kind":"call.answered"},{"kind":"call.spoke"},{"kind":"call.handed_off"},{"kind":"call.spoke"},{"kind":"call.turn_timed"},{"kind":"call.closing"},{"kind":"call.ended"}]}'
   bun verify db query "select json_extract(payload, '$.handOffID') as handOff, json_extract(payload, '$.firstAudioMs') as firstAudio, json_extract(payload, '$.handOffWaitMs') >= 2000 as waited, key_id is null as noText from records where kind = 'call.turn_timed'" --expect-data '{"rows":[{"handOff":"ask-1","firstAudio":600,"waited":1,"noText":1}]}'
   bun verify db query "select count(*) as reports from records r join records c on c.kind = 'call.started' and json_extract(r.payload, '$.from') = json_extract(c.payload, '$.taskID') where r.kind = 'task_message' and r.thread = 'conversation' and json_extract(r.payload, '$.kind') = 'report'" --wait-ms 10000 --expect-data '{"rows":[{"reports":1}]}'
   ```

## End state

- After step 1, the speech layer holds an open session.
- After step 3, the speech layer has said the holding line once and has no answer yet.
- After step 4, the speech layer has one answer for the one hand-off.
- After step 5, the call's thread holds the small talk, the hand-off, one `call.turn_timed` with no
  text and the closing, and the conversation holds the call's report.
