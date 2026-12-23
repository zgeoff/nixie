# Files

- **Decision records:** [0007](../../decisions/0007-crypto-shredding.md),
  [0072](../../decisions/0072-forget-is-narrow.md)

The files service keeps every file nixie holds: what you upload, what a code run writes, a drawn
picture, an attachment. It seals each one under its own key and opens it only to whom it belongs.
That much is built. This design lets the model see a picture and look closely at part of one, gives
you a list of every file, and lets a feature read back its own files.

## Shape

```mermaid
flowchart LR
  you -->|"files.upload, then the bytes"| service[files service]
  feature -->|"stage, save"| service
  service -->|sealed bytes| storage[folder or store]
  service -->|name and key| log[event log]
  thread[a thread's request] -->|readPicture| service
  service -->|scaled copy, never stored| model
  page[files page] -->|files.list| service
```

## Behaviours

A row marked built needs no work. Port each v1 test named here when v2 has no test of the same
behaviour.

| What v1 does                                                                              | v2             | v1 test to carry across, or the reason for a change                                                                    |
| ----------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Takes up to 4 pictures and 1 recording a message, and refuses one more before storing any | kept, built    | `it refuses a fifth image before it reads any`                                                                         |
| Reads a picture's type from its bytes                                                     | changed, built | A picture whose bytes aren't the type it claims is refused, so a page can't pass for one                               |
| Reads a recording's type and length from its bytes                                        | kept, built    | `readOwnerAudioFiles` tests                                                                                            |
| Shrinks your photo to 1568 pixels on the device and drops its location                    | changed, built | The server does it, so every client gets it, and the original leaves the device                                        |
| Keeps a file name with no path and no control character, cut to 100 characters            | kept           | Not built. The limit is 255                                                                                            |
| Refuses a recording while nothing can listen to it                                        | kept           | Not built                                                                                                              |
| Opens a file only to the thread that made it                                              | kept, built    | `it refuses a file of another thread`                                                                                  |
| Opens a library picture in every thread                                                   | kept           | `it sends an image by its short ID from any thread and writes no send row`                                             |
| Opens a photo or recording you sent on any thread                                         | changed        | The conversation opens every file you uploaded. A task opens only what it made or was given                            |
| Shows a picture whole, or one part of it enlarged, and keeps no copy                      | kept           | `it shows only the region, enlarged to the long edge`, `it adds no pixel when the shares add up with a rounding error` |
| Scales a picture for the model and leaves the stored file whole                           | kept           | The same tests, and the [agent](./agent.md) design's                                                                   |
| Shows a picture whose bytes happen to hold a card code                                    | kept           | `it shows a drawn image whose bytes hold a card code`. The [secrets](./secrets.md) design owns the scrub               |
| Lists code-run files newest first, 30 a page, by all, images or other                     | changed        | The list holds every feature's files. The order is by when each was saved                                              |
| Leaves working files and forgotten files out of the list                                  | kept           | `it leaves out the kept streams of a run`                                                                              |
| Serves a 512-pixel WebP thumbnail, made on each read and kept nowhere                     | kept           | `#images.readBytes serves a WebP thumbnail with a long edge of at most 512 pixels`                                     |
| Serves anything but a picture as plain bytes, so a browser never runs it                  | kept, built    | `#files.read serves a type that is not an image as application/octet-stream`                                           |
| Says that a file was forgotten, apart from one that never existed                         | changed, built | Both read as gone, so an ID tells a thread nothing                                                                     |

## Contracts

### A picture for the model

A picture that a message or a result shows reaches the model as a scaled copy. The copy is made as
the request is built, and nixie never stores one, so a forget and an expiry have no copy to find.

```ts
const picture = await files.readThreadFile.readPicture(threadID, fileID, {
  longEdge: 1568,
  maxBytes: 5 * 1024 * 1024,
});
// → { kind: 'picture', mediaType: 'image/jpeg', bytes, width: 1568, height: 1045 }
```

```ts
// The files module. The agent calls it, for a file its thread may open.
interface ThreadFiles {
  // …existing members
  readPicture: (threadID: string, fileID: string, fit: PictureFit) => Promise<PictureRead>;
}

interface PictureFit {
  longEdge: number;
  maxBytes: number;
  region?: PictureRegion; // enlarged to longEdge. A whole picture is never enlarged
}

// Shares of the picture's width and height, so the model needs no pixel size.
interface PictureRegion {
  left: number; // from 0, under 1
  top: number;
  width: number; // over 0, up to 1
  height: number;
}

type PictureRead =
  | {
      kind: 'picture';
      mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      bytes: Uint8Array;
      width: number;
      height: number;
    }
  | { kind: 'missing' } // unknown, forgotten, or not this thread's to open
  | { kind: 'damaged'; detail: string }
  | { kind: 'unreadable'; reason: string } // it doesn't decode
  | { kind: 'too-big'; maxBytes: number };

// The same work on bytes a feature already holds, such as a picture it imports. No I/O.
declare function fitPicture(bytes: Uint8Array, fit: PictureFit): Promise<FittedPicture>;
```

### Looking closely at part of a picture

`files.look` is a read. Its result names the file and the part, and the agent makes the copy.

```ts
await act('files.look', {
  file: 'fle_3k9a',
  region: { left: 0.5, top: 0.1, width: 0.2, height: 0.3 },
});
// → { picture: { file: 'fle_3k9a', region: { left: 0.5, … } } }, and the model sees that part
```

```ts
// The files module. Any operation may use it in its output, as the image library does.
const lookOutput = z.object({ picture: shownPicture() });
// shownPicture() is { file: field.file({ types: ['image/*'], isShown: true }), region?: PictureRegion }

interface FileField {
  // …existing fields
  region: PictureRegion | null; // the part to show, for a field made by shownPicture()
}
```

### What a feature does with its own files

```ts
// A drawn picture that every thread may show, and a working part that no list shows.
await files.save(tx.wired, picture, { copies: [image], isShared: true });
await files.save(tx.wired, layer, { copies: [project], isListed: false });

// A wall screen draws a widget with no thread. Another feature's file reads as missing.
const part = await files.readOwn(context, fileID); // → FileRead

// A check refuses a range past the end before anything is charged.
const info = await files.readInfo(tx, input.file); // → { durationMs: 61_000, … } or null
```

```ts
interface SaveOptions {
  copies: readonly SubjectRef[]; // the first is what the file was made with
  isShared?: true; // every thread may open it
  isListed?: false; // left out of files.list
}

interface Files {
  // …existing members
  readOwn: (context: Pick<FileReader, 'read'>, fileID: string) => Promise<FileRead>;
  // Gains the transaction of a check, an impact or an apply beside today's contexts.
  readInfo: (from: FileReader | FileAskerTx, fileID: string) => Promise<FileInfo | null>;
}

type FileAskerTx = FileAsker & { wired: WiredRead };
```

### The list

```ts
await act('files.list', { kind: 'image', limit: 30 });
// → { files: [{ file: 'fle_8d1c', name: 'chart.png', mediaType: 'image/png', bytes: 48210,
//       durationMs: null, savedAtMs, feature: 'code', threadID: 'thr_main',
//       madeWith: { type: 'code.run', id: 'run_22af' } }],
//     next: 41_822 }
```

```ts
interface FilesList {
  kind?: 'image' | 'other'; // left out, every file
  feature?: string;
  limit: number; // up to 100
  after?: number; // the next of the page before
}

interface ListedFile extends Omit<FileInfo, 'id' | 'name'> {
  file: string;
  name: string | null; // null when its record is damaged
  savedAtMs: number;
  feature: string; // files, for an upload
  threadID: string | null; // the thread that made it or first got it
  madeWith: SubjectRef | null; // the first of copies. For an upload, the message that brought it
}
```

```text
files_files, four more columns, filled from the clear part of files.saved
  saved_seq  INTEGER  -- the log position of the save, which orders the list
  is_shared  INTEGER  -- 0 or 1
  is_listed  INTEGER  -- 0 or 1
  thread_id  TEXT     -- null when no thread made it
```

### Uploads

```ts
const room = await act('files.upload', { mediaType: 'image/jpeg', bytes: 4_811_204 });
// → { file: 'fle_9c2e' }
await files.web.writeUpload(room.file, { name: 'fence.jpg', bytes }); // → { kind: 'stored' }
```

```ts
interface UploadRule {
  // …existing fields
  isOn?: WiredReadPort<[], boolean>; // left out, always on
}

interface FilesOptions {
  // …existing fields
  picture?: { longEdge: number; maxBytes: number }; // what an uploaded picture is shrunk to
  opensUploads?: (threadID: string) => boolean; // a thread that opens every file you uploaded
}

interface FilesWeb {
  // …existing members
  // A WebP of at most 512 pixels, for a file that files.open already opened.
  readThumbnail: (fileID: string) => Promise<FileRead>;
}
```

### Backup

```ts
await files.readSavedSince(tx.wired, 41_000);
// → [{ fileID: 'f3…', seq: 41_822 }], the files saved after that position and still kept
```

## Three cases through the contracts

**You ask about a small detail in a photo you sent a task last week.** The conversation finds the
message and calls `files.look` with the file and a region. `opensUploads` lets it, because you
uploaded the file. The result is stored with a file ID and four numbers. Each request that shows it
makes the part again. You forget the message, and the file goes with it. The next request finds no
file and shows the line that names it.

**A thread edits a picture that another thread drew.** The library saved it with `isShared`, so this
thread's request can show it. The draw's attempt reads the source at full size with `readOwn`, so an
edit never starts from the model's shrunken copy.

**You upload a photo and nixie restarts before you press Send.** The upload lived only in that
process. The clean-up removes its bytes, and Send answers that the file is gone. The page still
holds the photo, so it uploads again and sends the same message.

## Constraints

### Pictures

- `readPicture` returns a whole picture byte for byte when it is within both limits and every model
  reads its type.
- `fitPicture` always encodes afresh, so an uploaded photo never keeps its location.
- One build of nixie gives the same bytes for the same file and fit, so a repeated request matches
  the one before it.
- A region rounds outward to whole pixels, stops at the picture's edge, and keeps at least 1 pixel.
- A picture past 25 million pixels is refused from its header, before it decodes.
- A PNG that passes `maxBytes` becomes a JPEG. One still past it is `too-big`.
- The bytes of a copy never reach an event, a table or the disk. A caller that holds one in memory
  drops it when the file is forgotten.
- An animated picture shows its first frame once it is scaled or cut.

### Opening

- A thread opens a file it made, a file it was given, a file saved with `isShared`, and, when
  `opensUploads` names it, any file you uploaded. You open every file.
- `readOwn` opens only a file that the calling feature saved. Any other reads as `missing`.
- An unknown, a forgotten and a foreign file read alike to whoever asks.
- A file is looked up again once its bytes are read, so one forgotten meanwhile gives no bytes.
- `files.look` and `files.list` change nothing, and declare that they change no data.

### Uploads

- The name of an upload reaches nixie with its bytes. No action's input, card or activity row holds
  it, so a forget of the file leaves no name behind.
- A name keeps the part after its last slash or backslash. Each control character becomes a space,
  and the rest is cut to 255 characters. An empty name becomes `file`. The same holds for a file a
  feature stages.
- `isOn` is read when room is made for an upload. A rule turned off later doesn't stop a message
  that already holds one.
- A refused type names the types that are taken now.
- Only an action with the same actor and the same session in its cause can claim an upload.
- An upload whose message doesn't arrive within an hour is removed.

### The list

- The distribution offers `files.list` to you alone.
- No table holds a file name. The list opens the sealed records of one page, in one read.
- A damaged record lists its file with no name, and the rest of the page still loads.
- A forgotten file leaves the list in the same transaction, and a page that ends at one still has a
  valid `next`.
- A file saved before these columns existed is listed, isn't shared, and gets its position and
  thread when the projection is rebuilt.

### Stored bytes

- Bytes never change under their ID, so a backup copies each file once.
- `readSavedSince` leaves out a file that was forgotten since, and a file not yet saved.

### What arrives in the middle

| Arrives                | An upload                                                                              | A stage and save                                                               | A read, a look or a copy for the model                            | The clean-up                                             |
| ---------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------- |
| a forget               | The upload has no record yet. Its message forgotten, the file goes                     | The action is cut off when it read what was forgotten, and the staged bytes go | gives `missing`, also when the bytes were on their way            | wakes at once and removes the bytes                      |
| a pause                | goes on, because nothing leaves nixie                                                  | goes on. A send that would stage waits                                         | goes on                                                           | goes on                                                  |
| a crash or restart     | The key is gone, so the bytes open to nobody and are removed. The client uploads again | the same. The action runs again under its key                                  | nothing was kept                                                  | carries on from nixie's own notes                        |
| a full or failing disk | The upload answers an error, and the client can send the same bytes again              | `stage` throws, and the action fails                                           | `missing` when the bytes are gone, `damaged` when they don't open | tries again after 10 seconds, and reports it             |
| the same request twice | The second set of bytes gets `no-upload`                                               | One file, under the action's key                                               | the same answer                                                   | the second finds nothing to remove                       |
| an older store         | nothing waits there                                                                    | today's records                                                                | `is_shared` reads as no, `is_listed` as yes                       | the same                                                 |
| a restored store       | nothing waits there                                                                    | the same                                                                       | A file whose bytes the copy lacks reads as `missing`              | leaves a staged file's bytes to the store they came from |

No part of this service calls an outside service.

## Contracts shared with other pieces

| Contract                                                                       | Owner                                               | Who uses it                                                                                                                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `readPicture`, `shownPicture`, `collectFileFields`                             | files                                               | [agent](./agent.md), which plans which pictures a request carries, and [the assistant's tools](./tool-surface.md), which pass `{ fileID, region? }` to the agent |
| The line that names a file to the model, with its length for a recording       | [the assistant's tools](./tool-surface.md)          | files gives `durationMs`                                                                                                                                         |
| `writeUpload`, `readOpened`, `readThumbnail`                                   | files                                               | [web server](./web-server.md), which owns the routes and puts the session in the cause                                                                           |
| `describeFile`, `describeForget` for a `madeWith`                              | [web client](./web-client.md)                       | the files page, and each module whose records make files                                                                                                         |
| `readSavedSince`                                                               | files                                               | [backup](./backup-and-health.md)                                                                                                                                 |
| `copies` and what a forget follows                                             | [events and forgetting](./events-and-forgetting.md) | files                                                                                                                                                            |
| `checkInput`, which refuses a file the asker can't open before anyone is asked | kernel                                              | files                                                                                                                                                            |

## What each need got

| Need                                                      | Answer                                                                                                                                                   |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A list of files for you                                   | Provided. `next` is a position, so forgetting the last file of a page breaks nothing                                                                     |
| Files left out of the list                                | Provided as asked                                                                                                                                        |
| A feature reads its own file with no thread               | Provided as asked, as `readOwn`                                                                                                                          |
| A feature opens its file to the thread that asks          | Provided differently: `isShared` on the save. A read that opened a file would write an event, and the kernel fails a read that writes                    |
| A cut of part of a picture, as a staged file              | Provided differently: the result names the part, and `readPicture` makes it. A stored cut would turn a look into a change and leave a copy to forget     |
| A file's facts in a check or an impact                    | Provided as asked                                                                                                                                        |
| Files added since a position                              | Provided as asked                                                                                                                                        |
| Rules that turn sound off while nixie runs                | Provided, as `isOn`                                                                                                                                      |
| The conversation opens a file sent to a task              | Provided, as `opensUploads`                                                                                                                              |
| An uploaded picture keeps 2048 pixels                     | Refused as the default. v1 keeps 1568 for a photo you send, and 2048 for a picture it imports. The `picture` option raises it                            |
| A note, a fetched page or a skill as a file for a program | Refused here. The code feature takes the words through a port of its own and copies them into the sandbox. A saved file would be a second copy to forget |

## Decisions

- **Forgetting is narrow.** Forgetting a file leaves the code run that made it, and forgetting the
  code run takes its files. [0072](../../decisions/0072-forget-is-narrow.md)

## Designer's calls and assumptions

- **A thread opens only the files it made or was given.** A task that reads outside text can't reach
  a file of other work. `isShared` and `opensUploads` are the two exceptions.
- **The model's copy is made for each request and never stored.** A stored copy needs its own rule
  for a forget, an expiry and a backup. The cost is scaling a large picture again on each request.
  An upload is already small, so it is passed through.
- **An uploaded photo keeps v1's 1568 pixels.** Larger pictures come from features, whose files are
  stored whole, and a look into one uses its full size. The distribution can raise the number.
- **`isShared` is fixed when the file is saved.** Sharing one later would need a write, and no
  feature asks for it.
- **The list holds uploads and attachments too.** A list called Files that left some out would
  mislead. v1 listed only what code runs wrote.
- **A scaled picture comes out the same each time.** Two processes on the pinned Bun gave the same
  bytes for a PNG and a JPEG, at 4 and at 25 million pixels.
- **The builder cuts a region from decoded pixels.** The pinned Bun's picture codec can scale and
  has no crop.
- **Assumes a cut of a large picture is fast enough on the event loop.** v1 first scaled the whole
  picture to 2048 pixels, which bounds the time and costs detail. The builder times a cut of a
  25-million-pixel picture. Past 50 ms, the builder scales first, as v1 did.

## Accepted risks

- **A crash between an upload and its message loses the upload.** You see the message fail to send,
  and the page sends the file again.
- **An upgrade may scale a picture into different bytes.** The model provider then charges once for
  a request it had cached. Nothing else changes.
- **A thread that learns the ID of a shared picture can show it.** Only the image library shares
  files, and every thread that has its tools can list them anyway.

## Builder decides

- Where the 25-million-pixel limit is checked, and how a region is cut.
- The wording of each refusal and of the look's description.
- The names of internal functions, files and tests.

## Out of scope

- Which pictures a request carries, and which drop out first. The agent design owns both.
- Drawing, naming and pinning pictures, which the image library owns.
- Reading text out of a document.
