# recordings

The user sends a recording in the conversation, and the assistant asks a listening service about it.
The user saves one key to turn this on, on the page `/recordings`. Voice typing is a control beside
the composer, and needs no key.

## Sub-features

- the key: with no key, the composer offers no recording. "Save" beside the key field turns
  listening on, and "Disconnect" erases the key.
- model and prices: a price above 0 and up to 100 dollars is saved, and a question goes whatever it
  costs. The [spending page](feature-spending.md) shows the cost under "Listening to recordings".
  The cost of a question that wasn't billed, such as one with a wrong key, goes back.
- a question: the assistant asks about a whole recording, or about the part between 2 times. A part
  outside the recording never reaches the service.
- a task: it can ask only about a recording that it made. Can't be driven whole: a scripted task has
  no way to make a recording. To see the refusal, drive a task that asks about the user's recording.
- a forget: when the user forgets the file, the answers from it go, and the questions stay.
- voice typing: "Turn on voice typing" asks for the microphone, then reads "Voice typing on". Can't
  be driven: a blocked microphone, and one that doesn't start, because the browser of a check always
  allows its stand-in.

## How a user reaches it

- Open "Recordings" in the main navigation.
- In the conversation, press "Recording" under the message box.

## How to drive it

Type a key and take a snapshot. Two buttons on the page read "Save", so press the one in the key's
form with `browser click --ref <ref>`. At the first save, press "Add a passkey" in the dialog. The
browser holds the passkey itself.

```wringer
bun verify browser goto /recordings
bun verify browser type --role textbox --name Key --value pear-pear-pear-pear
bun verify browser snapshot
```

With a key saved, "Recording" shows beside "Photos" in the conversation. No browser command can pick
a file there, so make a sound file of 12 seconds, from the repo root:

```bash
bun -e "import { buildMP3Bytes } from './modules/files/src/test-utils/index.ts'; await Bun.write('/tmp/greenhouse.mp3', buildMP3Bytes(12))"
```

A stand-in answers each question with the text you give it. Queue its answer and the assistant's
question, then send the file with `send-upload`:

```wringer
bun verify action answer-recording --text 'A tap drips twice.'
bun verify action script-reply --ask-recording '{"question":"What drips?","from":"0:05","to":"0:12"}' --text 'It is the tap.'
bun verify action send-upload --path /tmp/greenhouse.mp3 --text 'What is that noise?'
bun verify browser goto /
bun verify browser snapshot --until-text 'It is the tap.'
bun verify listener received
```

`listener received` lists each question that the stand-in heard, with its part and the bytes of the
file. Read what the assistant got back with `model input`. For a task, queue `--task` with an
`askRecording` of its own, and the `fileID` of the recording. Read the short ID of each file with
`db query "select short_id from events_short_ids where subject_type = 'files.file'"`.

## Gotchas

- The stand-in refuses a key that ends in `wrong`, as the service refuses one that it doesn't know.
- nixie keeps a key without trying it, so a wrong key shows only at the first question.
- The stand-in keeps what it heard until `up --restart`, also after `action reset-data`.
- Send an MP3, because `send-upload` gives a WAV file a type that nixie takes no recording in.
- After a reload the browser forgets that it allowed the microphone, so the control starts over.
