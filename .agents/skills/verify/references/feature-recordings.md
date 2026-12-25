# recordings

The user sends a recording in the conversation, and the assistant asks a listening service about it.
The user saves one key to turn this on, on the page `/recordings`. Voice typing is a control beside
the composer, and needs no key.

## Sub-features

- the key: with no key, the composer offers no recording. "Save" beside the key field turns
  listening on, and "Disconnect" erases the key.
- model and prices: what a question costs counts against the allowance of "Listening to recordings"
  on the [spending page](feature-spending.md).
- a question: the assistant asks about a whole recording, or about the part between 2 times. A part
  outside the recording never reaches the service.
- a task: it can ask only about a recording that it made. Can't be driven whole: a scripted task has
  no way to make a recording. To see the refusal, drive a task that asks about the user's recording.
- a forget: when the user forgets the file, the answers from it go, and the questions stay.
- voice typing: "Turn on voice typing" asks for the microphone, then reads "Voice typing on". Can't
  be driven: a blocked microphone, and one that doesn't start, because the browser of a check always
  allows an invented one.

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

Press "Recording" to pick an invented file, a 12-second tone named `greenhouse.wav`. A stand-in
answers each question with the text you give it. Queue the assistant's question, then send a
message:

```wringer
bun verify browser goto /
bun verify browser click --role button --name Recording
bun verify browser snapshot --until-text greenhouse.wav
bun verify action answer-recording --text 'A tap drips twice.'
bun verify action script-reply --ask-recording '{"question":"What drips?","from":"0:05","to":"0:12"}' --text 'It is the tap.'
bun verify browser type --role textbox --name Message --value 'What is that noise?'
bun verify browser click --role button --name Send
bun verify listener received
```

`listener received` lists each question that the stand-in heard, with its part and the bytes of the
file. Read what the assistant got back with `model input`. For a task, queue `--task` with an
`askRecording` of its own, and the `fileID` of the recording. Read the short ID of each file with
`db query "select short_id from events_short_ids where subject_type = 'files.file'"`.

## Gotchas

- The stand-in refuses a key that ends in `wrong`, as the service refuses one that it doesn't know.
  nixie tries such a question 3 times, 30 seconds and then 2 minutes apart, so run
  `bun verify action advance-clock --minutes 1`, and then again with 2.
- nixie keeps a key without trying it, so a wrong key shows only at the first question.
- The stand-in keeps what it heard until `up --restart`, also after `action reset-data`.
- After a reload the browser forgets that it allowed the microphone, so the control starts over.
