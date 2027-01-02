# recordings

Use `local` for the listening service stand-in. A preview has no stand-in even with scripted
replies.

The user sends a recording in the conversation, and the assistant asks a listening service about it.
The user chooses an account on `/recordings` and separately allows it to listen. Voice typing is
behind "+" in the composer and needs no account.

## Sub-features

- Attach a recording even before connecting a listening service. The "Recordings for" switch ends
  that account's access to audio without turning off pictures.
- Enter prices from $0 to $100. nixie caps each
  [price](../../../../modules/recordings/src/settings/build-recordings-settings.ts) to catch
  misplaced decimals. The total for a question can exceed $100. See the cost under "Listening to
  recordings" on the [spending page](feature-spending.md). nixie gives back the cost of a question
  the service didn't bill.
- a question: the assistant asks about a whole recording, or about the part between 2 times. A part
  outside the recording never reaches the service.
- a forget: forget the recording. You can still read the earlier questions and answers.
- voice typing: "Turn on voice typing" asks for the microphone, then reads "Voice typing on". Can't
  be driven: a blocked microphone, and one that doesn't start, because the browser of a check always
  allows its stand-in.

## How a user reaches it

- In Tinker, open "Recordings".
- In the conversation, press "+", then "Recording".

## How to drive it

On `local`, [connect a Google Gemini account](feature-models.md#connect-an-account) with only
pictures allowed. Open "Recordings" and choose its "Account" under "Model and prices" by ref.

```wringer
bun verify browser goto /recordings
bun verify browser snapshot --until-text 'Model and prices'
```

Press "Save" after choosing the account. Read why the assistant can't listen yet. Turn on the
"Recordings for" switch with that account's name and reload. Change the price of a question to zero,
press "Save" and wait for "Saved." Reload the page and check the saved price. Then choose another
account and check that both prices clear.

Send a file with `send-upload` because the browser commands can't pick a file. Use `bun -e` to write
`buildMP3Bytes(12)` from
[the files feature's test utils](../../../../modules/files/src/test-utils/index.ts) to
`/tmp/greenhouse.mp3`.

Set the stand-in's reply with `answer-recording`. Script the assistant's question and reply, then
send the file.

```wringer
bun verify action answer-recording --text 'A tap drips twice.'
bun verify action script-reply --ask-recording '{"question":"What drips?","from":"0:05","to":"0:12"}' --text 'It is the tap.'
bun verify action send-upload --path /tmp/greenhouse.mp3 --text 'What is that noise?'
bun verify browser goto /
bun verify browser snapshot --until-text 'It is the tap.'
bun verify listener received
```

Use `listener received` to check the question, time bounds, and audio byte count. Use `model input`
to read the listener's reply in the model's last input. To ask about a recording by ID, find the
file's short ID, with the `data.file` that `send-upload` printed as `<file>`, and pass it as
`fileID` in `--ask-recording`:

```wringer
bun verify db query "select short_id from events_short_ids where subject_type = 'files.file' and subject_id = '<file>'"
```

## Gotchas

- To check a wrong key, connect an account with a key ending in `wrong` and ask about a recording.
  nixie saves the key without testing it. The stand-in refuses the request before it records the
  question.
- To clear what the stand-in heard, run `up --restart`, because `action reset-data` keeps it.
- Name a recording with the ending of its format, such as `.wav` or `.m4a`, because `send-upload`
  picks the type from the file's name. An MP4 with video is a file the assistant can't listen to.
- To exercise the upload path on `local`, use `buildMP3Bytes(1190)`. Base64 takes the fixture past
  [Gemini's 20 MB inline request limit](https://ai.google.dev/gemini-api/docs/audio#inline-audio).
  The fixture holds MP3 frame headers and zeros. Check the question with `listener received` and see
  the upload and cleanup in the
  [adapter test](../../../../adapters/inference-gemini/src/create-gemini-listener.test.ts).
- After a reload, open "+". If "Turn on voice typing" appears, press it again.
