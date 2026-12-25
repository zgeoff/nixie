# Files

- **Decision records:** [0007](../../decisions/0007-crypto-shredding.md),
  [0072](../../decisions/0072-forget-is-narrow.md)

The files service keeps every file nixie holds: what you upload, what a code run writes, a drawn
picture, an attachment. It seals each one under its own key and opens it only to whom it belongs. It
cuts a picture to the part and the size that the model sees, gives you a list of every file, and
lets a feature read back its own files.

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

v2 does every row, except where a row says otherwise. The tests named are v1's, and v2 covers them
under its own titles.

| What v1 does                                                                                | v2            | v1 test, or the reason for a change                                                                                                                                                       |
| ------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Takes up to 4 pictures and 1 recording a message, and refuses one more before storing any   | kept          | `it refuses a fifth image before it reads any`                                                                                                                                            |
| Reads a picture's type from its bytes                                                       | changed       | An uploaded picture whose bytes aren't the type it claims is refused                                                                                                                      |
| Reads a recording's type and length from its bytes                                          | kept          | `#conversation.send reads the type from the bytes, whatever type the client claims`, `#conversation.send stores an MP3 under the message, and the thread lists its type, length and name` |
| Shrinks your photo to 1568 pixels on the device and drops its location                      | changed       | The server does it, so every client gets it, and the original leaves the device                                                                                                           |
| Keeps a file name with no path and no control character, cut to 100 characters              | changed       | The limit is 255                                                                                                                                                                          |
| Refuses a recording while nothing can listen to it                                          | built in part | `#conversation.send refuses audio when the listen feature is off`. The switch `isOn` is built, and [voice](../features/voice.md) is to set it. Until then nixie takes recordings          |
| Decodes and encodes each picture a tool shows, so a broken one can't stall the conversation | kept          | `it returns a JPEG cut off halfway as a whole JPEG the model can read`, `it returns a PNG whose header reads cleanly but whose pixels never arrive as unreadable`                         |
| Scrubs each known secret from the files a tool makes                                        | changed       | `it cuts a value from each attachment and keeps an attachment that holds none`. A picture stays whole, because a cut breaks it                                                            |
| Opens a file only to the thread that made it                                                | kept          | `it refuses a file of another thread`                                                                                                                                                     |
| Opens a library picture in every thread                                                     | built in part | `isShared` is built, and no feature draws pictures. `it sends an image by its short ID from any thread and writes no send row`                                                            |
| (new)                                                                                       | new           | The conversation opens every file you uploaded. A task opens only what it made or was given                                                                                               |
| Shows a picture whole, or one part of it enlarged, and keeps no copy                        | kept          | `it shows only the region, enlarged to the long edge`, `it adds no pixel when the shares add up with a rounding error`                                                                    |
| Shows a picture whose bytes happen to hold a card code                                      | kept          | `it shows a drawn image whose bytes hold a card code`. The [secrets](./secrets.md) design owns the scrub                                                                                  |
| Lists code-run files newest first, 30 a page, by all, images or other                       | changed       | The list holds every feature's files, ordered by when each was saved                                                                                                                      |
| Leaves working files and forgotten files out of the list                                    | kept          | `it leaves out the kept streams of a run`                                                                                                                                                 |
| Serves a 512-pixel WebP thumbnail, made on each read and kept nowhere                       | kept          | `#images.readBytes serves a WebP thumbnail with a long edge of at most 512 pixels`                                                                                                        |
| Serves anything but a picture as plain bytes, so a browser never runs it                    | kept          | `#files.read serves a type that is not an image as application/octet-stream`                                                                                                              |
| Says that a file was forgotten, apart from one that never existed                           | changed       | Both read as gone, so an ID tells a thread nothing                                                                                                                                        |
| Deletes a file that a tool made after 365 days                                              | changed       | A file stays until you forget it, or what it came from                                                                                                                                    |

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
// The agent module declares this port, and the files service fits it.
interface ThreadFiles {
  subjectType: string; // of a file's subject, by which its short ID is found
  readInfo: (
    threadID: string,
    fileID: string,
    wired?: WiredRead,
  ) => Promise<FileInfo | { kind: 'damaged' } | null>;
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
  fileID: 'fle_3k9a',
  region: { left: 0.5, top: 0.1, width: 0.2, height: 0.3 },
});
// → { picture: { file: 'fle_3k9a', region: { left: 0.5, … } } }, and the model sees that part
```

```ts
// The output of files.look. An optional region beside a field that isShown is the part to show.
const lookOutput = z.object({
  picture: z.object({ file: field.file({ isShown: true }), region: pictureRegion.optional() }),
});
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
  // Also takes the transaction of a check, an impact or an apply.
  readInfo: (
    from: FileReader | FileAskerTx,
    fileID: string,
  ) => Promise<FileInfo | { kind: 'damaged' } | null>;
}

type FileAskerTx = FileAsker & { wired: WiredRead };

// The service the distribution holds. No feature gets this member, because it names every
// feature's files.
interface FilesService {
  // …existing members
  // For the backup's monthly check, which asks about the moment its copy was made.
  listKept: (wired: WiredRead, asked: { savedBeforeMs: number }) => Promise<readonly string[]>;
}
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
  file?: string; // this one file alone
  madeWith?: SubjectRef; // the files made with this one thing, such as a code run
  limit: number; // up to 100
  after?: number; // the next of the page before
}

interface ListedFile extends Omit<FileInfo, 'id' | 'name'> {
  file: string;
  name: string | null; // null when its record is damaged
  savedAtMs: number;
  feature: string; // files, for an upload
  threadID: string | null; // the thread that made it, or else the first it was opened to
  madeWith: SubjectRef | null; // the first of copies. For an upload, the message that brought it
}
```

```text
files_files, the columns of the list, filled from files.saved
  saved_seq       INTEGER  -- the event's place in the log, which orders the list
  saved_at_ms     INTEGER  -- the event's time
  made_with_type  TEXT     -- the first reference in the role copies
  made_with_id    TEXT
  is_shared       INTEGER  -- 0 or 1. A record without the field reads as 0
  is_listed       INTEGER  -- 0 or 1. A record without the field reads as 1
  thread_id       TEXT     -- the first of threadIDs, or else the first that files.opened names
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
  scrubBytes: (bytes: Uint8Array) => Uint8Array; // cuts out each secret nixie knows
  picture?: { longEdge: number; maxBytes: number }; // what an uploaded picture is shrunk to
  opensUploads?: (threadID: string) => boolean; // a thread that opens every file you uploaded

  // Another thread whose files this one opens too, such as those of an imported one-off task
  pickSharedThread?: (threadID: string) => string | null;
}

interface FilesWeb {
  // …existing members
  operations: { upload: string; open: string }; // by name, for the route that runs them

  // A WebP of at most 512 pixels, for a file that files.open already opened.
  // no-thumbnail: not a picture, or one that doesn't decode. The route answers 404 for it.
  readThumbnail: (fileID: string) => Promise<FileRead | { kind: 'no-thumbnail' }>;
}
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

- `readPicture` returns a picture byte for byte only when nixie encoded it, as it does an upload,
  and it is within both limits. It decodes and encodes every other picture, however small.
- `fitPicture` always encodes afresh, so an uploaded photo never keeps its location.
- One build of nixie gives the same bytes for the same file and fit, so a repeated request matches
  the one before it.
- A region rounds outward to whole pixels, stops at the picture's edge, and keeps at least 1 pixel.
- A picture past 25 million pixels is refused from its header, before it decodes.
- A PNG that passes `maxBytes` becomes a JPEG. One still past it is `too-big`.
- The bytes of a copy never reach an event, a table or the disk. A caller that holds one in memory
  drops it when the file is forgotten. The one exception is a
  [copy of a request](../../architecture/request-copies.md) that you chose to keep.
- An animated picture shows its first frame once it is scaled or cut.

### Opening

- A thread opens a file it made, a file it was given, a file saved with `isShared`, and, when
  `opensUploads` names it, any file you uploaded. It also opens the files of the thread that
  `pickSharedThread` gives for it. You open every file. `probeCanOpen` holds this one rule for every
  path.
- An upload is a file whose saving feature is `files`.
- An input that names a file which its asker may not open is refused. In a field that takes a file
  or a text, that holds for each text that is a file's ID, and any other text passes.
- `isShared` opens a file to threads alone. A worker reads its own feature's files with `readOwn`.
- `readOwn` opens only a file that the calling feature saved. Any other reads as `missing`.
- A file is looked up again once its bytes are read, so one forgotten meanwhile gives no bytes.
- A damaged record reads as `damaged`, and never throws. Only a store that can't be read throws.
- `files.look` takes `field.file({ types: ['image/*'] })`, so any other file is refused before the
  action begins.
- `files.look` and `files.list` declare that they change no data.

### Uploads

- The name of an upload reaches nixie with its bytes. No action's input, card or activity row holds
  it. A tool result that listed the file keeps the name after a forget of the file alone.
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
- A list leaves out a file whose record is damaged, and the rest of the page still loads. A read
  that names a `file` or `madeWith` gives it with no name.
- A forgotten file leaves the list in the same transaction, and a page that ends at one still has a
  valid `next`.
- The projection's version goes from 1 to 2, so the first start after the upgrade fills the columns
  for every file.

### Stored bytes

- Bytes never change under their ID, so a backup copies each file once.
- The bytes are in the folder that `NIXIE_FILES_DIR` names, or in the store when it is unset. The
  import from v1 keeps them in the store, and refuses to work while `NIXIE_FILES_DIR` is set.
- `stage` scrubs every secret nixie knows from a file's bytes before it seals them. A picture and an
  upload of yours stay whole. A file counts as a picture only when its bytes decode as the type it
  claims, so text sent as a picture is scrubbed. Past 25 million pixels, its header alone decides.
- No expiry removes a file. A file goes when you forget it or what it copies.
- `listKept` gives the ID of every file saved before that moment and still kept, so a file saved
  after a backup was staged doesn't fail its check.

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

| Contract                                                   | Owner                                                      | Who uses it                                                                            |
| ---------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `ThreadFiles`                                              | [agent](./agent.md), which plans the pictures of a request | files fits it                                                                          |
| `isShown`, and the walk of a value beside its schema       | [kernel](../../architecture/actions.md)                    | files, the agent, and the tool package, which passes `{ fileID, region? }` on          |
| `writeUpload`, `readOpened`, `readThumbnail`, `operations` | files                                                      | [web server](./web-server.md), which owns the routes and puts the session in the cause |
| `describeFile`, and `describeForget` for a `madeWith`      | [web client](./web-client.md)                              | the files page, and each module whose records make files                               |
| `listKept`                                                 | files                                                      | [backup](./backup-and-health.md)                                                       |
| `scrubBytes`, for a staged file                            | [secrets](./secrets.md)                                    | files, passed by the distribution                                                      |
| `copies`, and what a forget follows                        | [events and forgetting](./events-and-forgetting.md)        | files                                                                                  |

## Decisions

- **Forgetting is narrow.** Forgetting a file leaves the code run that made it, and forgetting the
  code run takes its files. [0072](../../decisions/0072-forget-is-narrow.md)

## Designer's calls and assumptions

- **A thread opens only the files it made or was given.** A task that reads outside text can't reach
  a file of other work. `isShared`, `opensUploads` and `pickSharedThread` are the exceptions.
- **The model's copy is made for each request and never stored.** A stored copy needs its own rule
  for a forget, an expiry and a backup. The cost is scaling a large picture again on each request.
- **An uploaded photo keeps 1568 pixels.** The distribution can raise the number. A feature's file
  is stored whole, and a look into it uses its full size.
- **A scaled picture comes out the same each time.** Two processes on the pinned Bun gave the same
  bytes for a PNG and a JPEG, at 4 and at 25 million pixels.
- **A region is cut from decoded pixels.** The pinned Bun's picture codec can scale and has no crop.
  The cut reads the pixels a piece at a time, so cutting a picture of 25 million pixels to a long
  edge of 1568 pixels blocked the event loop for 12 ms at most. A cut that kept 5,000 pixels of
  noise blocked it for 55 ms at worst, and no model asks for one that large.

## Accepted risks

- **A crash between an upload and its message loses the upload.** The page sends the file again.
- **A large file takes several times its size in memory.** A file of 50 MB took 315 to 350 MB to
  save in the store and 230 MB to read, against about 100 MB and 160 MB in a folder. A host with
  little memory keeps its files in a folder.
- **The scrub finds no secret inside a compressed file,** such as a zip or a spreadsheet. It also
  leaves a secret in a picture's bytes, such as in text after the picture's end, or behind the
  header of a picture too large to decode. A task that writes such a file can keep a password it was
  shown, so forget the file when you find a password in it.
- **The scrub of a large file holds up other work.** Scrubbing 20 MiB, the most that a code run
  writes, took 0.1 to 0.4 seconds.
- **Pictures are decoded in nixie's own process,** also those from outside. One that crashes the
  decoder restarts nixie, and the work goes on.
- **An upgrade may scale a picture into different bytes,** which costs one cached request.

## Not built yet

- **A list without damaged files.** Today `files.list` gives each one with no name, whatever the
  read names. [Files](../features/files.md) is to leave them out.
- **The switch for recordings.** The standard distribution sets no `isOn`, so nixie takes a
  recording that nothing can listen to. [Voice](../features/voice.md) is to set it.
- **A picture library.** No feature draws a picture, so the drawn picture in the sketches and in the
  second case is an example. [Images](../features/images.md) is to add one.
- **An import from v1 into a files folder.** Nothing moves the files of an imported store to a
  folder.
- No Compose or Kubernetes recipe for a deployment exists. The
  [deployment design](../features/deployment.md) covers them.
- No test measures how long a cut of a 25-million-pixel picture blocks the event loop. The target is
  under 50 ms.

## Out of scope

- Which pictures a request carries, and which drop out first. The agent design owns both.
