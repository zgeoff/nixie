# What a message shows the model

- **Decision records:** [0060](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)
- **Read with:** [the agent](agent.md), [files](files.md)

A message can hold words you pasted, files you attached and pictures that a feature shows. The agent
marks each part that isn't your own words, puts the pictures in the request, and leaves out the
oldest when there are too many. None of it is built.

## Shape

```mermaid
flowchart LR
  message[a message] -->|words, spans, files| marks[marks with one block ID]
  result[a tool's result] -->|pictures| marks
  marks --> plan[what fits the limit]
  files[files] -->|a scaled copy| plan
  plan -->|markers and pictures| request[a model request]
```

## Behaviours

The last column names the v1 test to carry across, or the reason for a change.

| What v1 does                                                                                               | v2      | Test or reason                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wraps each pasted or dropped part in a block with a fresh ID                                               | kept    | `it keeps a pasted closing tag inside the block it was pasted in`, `it wraps each span you pasted or dropped in its own block with a fresh ID on both tags`            |
| Marks every attached picture and recording as not your own words                                           | kept    | `it renders a numbered marker with a fresh random ID for each image, in the order sent`, `it renders a marker with the name and length of each audio file`             |
| Shows the model pictures from a message, a tool's result and an approved call's result                     | kept    | `it stores each image of a message as a block with its digest and size, keeps its bytes as an attachment, and sends them in base64`                                    |
| Sends at most 100 pictures and 24 MiB of them, in base64, and past that leaves out the oldest down to half | kept    | `it cuts the oldest records once the count passes, down to half of it`, `it keeps the record with the newest image whole when that record alone passes half the limit` |
| Tells the model what it can no longer see                                                                  | kept    | `it leaves the oldest images out with an images record and its notice once the input passes the count, and sends the one marker each image had`                        |
| Stores which pictures were left out                                                                        | changed | The recorded requests give the same answer again, so nothing is stored                                                                                                 |
| Refuses once a message whose own pictures pass the limit, then goes on with its markers                    | kept    | `it answers the next message, with the markers and none of the images of an earlier message whose images alone pass the limit`                                         |
| Takes unread messages up to the picture limit, and leaves the rest for the next step                       | kept    | `it takes unread messages up to the profile's image limit, and leaves the rest for the next step`                                                                      |
| Stops the turn when a stored picture is missing or damaged                                                 | changed | Its marker says that it is gone, and the turn goes on, because one lost file must not stop the conversation                                                            |

## Contracts

### What a message says

The tool package words a message and passes on what isn't your own. The agent wraps those parts,
because only it has the input's block ID.

```ts
// a photo of a letter, with one pasted line
{
  // …existing fields
  text: 'Can you answer this?\n\nReply by Friday',
  pasted: [{ start: 22, end: 37, source: 'pasted' }],
  files: [{ fileID: '5c1e…' }],
}
// <owner-message id="msg_ad3a" from="Robin" sent="…">
// Can you answer this?
//
// <pasted id="b7f2">Reply by Friday</pasted id="b7f2">
// <dropped-image id="b7f2-1" n="1" file="file_8k2m"/>     the picture follows its marker
// </owner-message>
```

```ts
// The agent module.
interface ThreadMessage {
  // …existing fields
  pasted?: readonly PastedSpan[]; // the threads module's type
  files?: readonly FileRef[]; // files that came with the words, each marked as not your own
  pictures?: readonly FileRef[]; // pictures that a feature shows, such as one in a late result
  isSpoken?: true; // heard, such as on a call: the element says spoken="true"
  isCutShort?: true; // said, and perhaps not heard to its end: the element says cut-short="true"
  changed?: Changed; // a late result whose action changed something, as below
}

// The full ID. The marker shows the short one. region: the part of a picture to show, as files sets it
type FileRef = { fileID: string; region?: PictureRegion };
```

```text
<dropped-image id="b7f2-1" n="1" file="file_8k2m"/>
<dropped-audio id="b7f2-2" n="1" file="file_3qxd" name="voice note.m4a" duration="0:41"/>
<dropped-file id="b7f2-3" n="1" file="file_9tw4" name="plan.pdf" type="application/pdf" bytes="48211"/>
<tool-image id="c08d-t1" file="file_2mvn"/>     beside a result, where the picture doesn't go
```

### Pictures in a request

```ts
// The agent module. Each provider adapter puts a picture right after its marker.
type ModelMessage =
  | { role: 'user'; text: string; pictures?: readonly ModelPicture[] }
  | {
      role: 'result';
      pictures?: readonly ModelPicture[];
      loads?: readonly ToolSpec[] /* …existing */;
    }
  | AnswerMessage;

interface ModelPicture {
  marker?: string; // the line that names it. A tool's result has none
  mediaType: string; // png, jpeg, webp or gif
  data: string; // base64
}

interface AgentOptions<Profile> {
  // …existing fields
  files?: ThreadFiles; // left out, the model sees markers alone
}

// The agent declares what it needs, and the files service fits it.
interface ThreadFiles {
  readInfo: (threadID: string, fileID: string) => Promise<FileInfo | { kind: 'damaged' } | null>;
  readPicture: (threadID: string, fileID: string, fit: PictureFit) => Promise<PictureRead>;
}

// The model providers' design owns ChosenModel. The agent relies on these fields.
interface ChosenModel<Profile> {
  // …existing fields
  pictures?: { count: number; bytes: number } | null; // left out: 100 and 24 MiB. null: it sees none
}
```

```text
clear part of agent.input and agent.call-ended, each field optional
  files     [{ fileID, mediaType, bytes, durationMs }]  what came with a message
  pictures  [{ fileID, region, mediaType, bytes }]      what a feature or a tool showed
```

The [files design](files.md) owns `readPicture`, which scales a copy for each request and stores
none. The agent asks for 1568 pixels on the longer side. It reads each picture once before it
records the message or result, and keeps the size of that copy as `bytes`.

## A case that proves it

You drop a photo of a letter on the page, paste one line from an email, and ask for an answer. The
model reads your question as yours, the line inside a `pasted` block, and the photo after its
marker. A pasted line that holds a closing tag of its own stays inside the block, because its ID is
random. Weeks later the photo is past the limit. The model reads its marker and a notice, and can
still name the file to look at it again.

## When something interrupts

|                                 | Forget                                                             | Pause                                | Crash or restart                     | Silence                            | The same again                                         |
| ------------------------------- | ------------------------------------------------------------------ | ------------------------------------ | ------------------------------------ | ---------------------------------- | ------------------------------------------------------ |
| Reading a picture for a request | The request sends nothing, and the step builds again with a marker | The step ends and builds again later | Nothing was sent, so it builds again | A read that fails shows the marker | The same records and limit leave out the same pictures |

**An older store.** An input with no `files` had none, and one with no `pasted` had no marked parts.

## Constraints

- Every attached file is marked, however you attached it. The agent takes no flag that says
  otherwise.
- A block's ID is random, is made with the input, and is the same on every request.
- The threads module keeps no spans that overlap or run past the text, so such a text shows as you
  wrote it, as in v1.
- A name in a marker is escaped, and is read from the file for each request, so no record copies it.
- The agent asks `readPicture` for 1568 pixels on the longer side and 5 MiB at most. A new build of
  nixie may scale a picture differently, which costs one prompt cache.
- The model never gets a recording's bytes, or a picture of any type but the four.
- A picture that reads as missing, damaged, unreadable or too big leaves its marker, with
  `shown="no"` and the reason.
- A picture counts by its recorded size, in base64. Which ones go follows from the records and the
  limit alone, so a later request leaves out the same ones as the request before it.
- Past the limit, the newest records that fit half of it stay, whole. A record is never split.
- A message of the current turn that passes the limit alone ends the turn as failed, with a sentence
  that says so. From the next turn on it is markers and a notice.
- A tool's result that passes the limit alone shows markers and a notice, and the turn goes on.
- A transcript that opens again shows the pictures of the open turn. Older ones are markers, with
  the file's ID for a closer look.
- When a model refuses a request that held pictures, the failure gives their number and the model's
  limit, so you know what to leave out.
- Messages left out for the picture limit don't join the open turn. They open the next one.
- A forget of a picture cuts a request that carries it, as [the agent](agent.md) says. The
  transaction that keeps the answer looks for each picture once more.
- A message with a file and no words starts a turn, and context sources get an empty text.

## Contracts shared with other pieces

| Contract                                                  | Owner                      | Who else must keep to it               |
| --------------------------------------------------------- | -------------------------- | -------------------------------------- |
| `ThreadMessage`, `FileRef`, `ModelPicture`, `ThreadFiles` | agent                      | tool package, provider adapters, files |
| `PictureFit`, `PictureRead`, `PictureRegion`              | files                      | agent                                  |
| `ChosenModel.pictures`                                    | model providers            | agent                                  |
| `PastedSpan`, words that were heard                       | [threads](thread-steps.md) | agent                                  |

## What each need got

| Need                                 | Answer                                                                                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Pasted parts marked for the model    | Provided as asked                                                                                                         |
| Files and pictures on a message      | Provided differently: `files` marks every one, with no flag for a dropped file, and `pictures` holds what a feature shows |
| A picture in a tool's result, scaled | Provided, with `readPicture` from files                                                                                   |
| A reply cut short on a call          | Provided as `isCutShort`                                                                                                  |
| Words heard on a call                | Provided as `isSpoken`                                                                                                    |

## Decisions

- **One harness on the event log.** It builds each request from the records alone.
  [0060](../../decisions/0060-one-harness-a-thin-loop-on-the-event-log.md)

## Designer's calls and assumptions

- **A marker shows the file's short ID.** The model can then send the file or look closer at it. A
  marker with a number alone, as in v1, would leave it nothing to pass.
- **Assumes each model API takes a picture of 5 MiB.** The builder sends one to each. An API that
  refuses gets a lower limit in its adapter.

## Accepted risks

- **An old picture leaves the model's sight.** Its marker stays, and the model can ask for it again.

## Builder decides

- The wording of the notices, starting from v1's.

## Open questions

None.

## Out of scope

- The composer, and the closer look at a picture, which belong to the conversation and files.
- What a recording says, which a tool of its own feature answers.

## Build order

1. Spans and markers, with the block ID kept in the input.
2. Pictures of a message, on each provider's adapter, once files has `readPicture`.
3. Pictures of a tool's result and of a late result.
4. The limit, the notices and the retry with fewer pictures.

First tests: a pasted closing tag stays inside its block; a damaged picture shows a marker and the
turn goes on; the same records leave out the same pictures after a restart.

## Done when

- [ ] The case above passes end to end on each provider's adapter, with a real picture.
- [ ] A forget of the picture while a request is out keeps no answer about it.
- [ ] A message whose own pictures pass the limit is refused once, and the next message is answered.
- [ ] Every attached file has a marker, and the model never gets a recording's bytes.
- [ ] Each v1 test named under Behaviours passes on v2.
