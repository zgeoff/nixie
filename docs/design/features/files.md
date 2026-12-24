# Files page

The files page shows every file that nixie keeps, newest first: what a code run wrote, what you
uploaded, and what arrived with a message. You open or save one, go to where it came from, and can
forget it.

## Behaviours

| v1                                                                                                            | v2      | Why                                                                        |
| ------------------------------------------------------------------------------------------------------------- | ------- | -------------------------------------------------------------------------- |
| List the files that code runs wrote, newest first, with more as you scroll                                    | changed | The page lists every feature's files, because v2 keeps them in one service |
| Filter by all, images or other files                                                                          | kept    |                                                                            |
| A picture shows as a thumbnail once it scrolls into view. Any other file shows its name, type and size        | kept    |                                                                            |
| Open a picture in full size, or save any file                                                                 | kept    |                                                                            |
| Say which thread the file is from, and link to it                                                             | kept    |                                                                            |
| Say whether the assistant sent the file to you                                                                | kept    |                                                                            |
| Forgetting a file forgets the whole code run, with its output and its other files, and the page says so first | kept    |                                                                            |
| The page never navigates to a file's bytes                                                                    | kept    |                                                                            |
| Anything that isn't a picture is served as plain bytes, so a browser never runs it                            | kept    | Built                                                                      |

The gallery of made pictures belongs to the images sketch, and uses the same list.

## Listing files

The files service owns the facts, so it owns the list. Only you hold the operation:

```ts
// files.list
{ kind: 'image', limit: 30, after: 41_900 } // kind is 'image', 'other' or left out
// => {
//   files: [{
//     file: 'fle_8d1c', name: 'chart.png', mediaType: 'image/png', bytes: 48210,
//     durationMs: null, savedAtMs, feature: 'code', threadID: 'thr_main',
//     madeWith: { type: 'code.run', id: 'run_22af' },
//   }],
//   next: 41_822, // a place in the log
// }
```

- `madeWith` is the first subject that the save named in `copies`, and the message that brought an
  upload. The service never learns what a code run is.
- The list leaves out staged, dropped and forgotten files, and files that a feature saved as its own
  working parts with `isListed: false`.

- The store's tables hold no file name, because a name can hold your words. The list opens the
  sealed event of each file on the page it returns. A damaged record shows with no name.

## Opening and saving

The page reads the bytes from the web route, `GET /rpc/files/<file>`, which checks the session. A
thumbnail is the same route with `?size=thumbnail`, a WebP of at most 512 pixels that nixie keeps
nowhere.

## Forgetting from the page

Forgetting a code run takes its files, and forgetting a file alone leaves the run. Before a forget,
the page asks each module what the forget takes, and shows the answers. The files module owns every
file, so only that module can name another action to run in place of a forget of the file alone:

```ts
// The files feature's web module, asked about the file.
// describeForget?: (subject: SubjectRef, read: ReadAct) => Promise<ForgetDescription | null>
await describeForget({ type: 'files.file', id: 'fle_8d1c' }, read);
// → { lines: [{ sentence: 'A code run wrote this file, so nixie forgets the whole run: …',
//       items: ['chart.png', 'chart.csv'] }],
//     forget: { operation: 'code.forget', input: { run: 'run_22af' } } }
```

- When you forget an upload itself, each message in which nixie sent it goes too, and the message
  that brought it stays.
- When the file came from anything but an upload or a code run, the page forgets the file alone and
  says that what it came from stays.
- The page says that a code run which read the file loses what it printed, and that the files which
  that run wrote stay and may still hold the words. It says so for every file, because it can't tell
  which files a code run read.
- A message in which nixie sent back a file stays when you forget the message that brought the file.
  It shows without the file.
- A file that a message or a note still names shows there as forgotten.
- When a file is forgotten while the page opens it, the page says "The file is gone."
- When nixie restarts before it answers, the page sends the same press again, and the code run is
  forgotten once.
- A pause changes nothing on this page.

## The assistant's side

The assistant has no tool for this list. It reaches a file by the ID it read in the thread, and
`code.send-file` sends one to you.

A tile says where its file came from and whether the assistant sent it to you. The page asks every
module's `describeFile` and shows each line. Tasks names the task whose thread the file is in, and
the files module says that a code run wrote it:

```ts
describeFile: async (file, read) => ({ label: 'From the task “Seed order”', to: '/tasks/tsk_4f2a' }),
```

## Core designs it uses

- [Files](../core/files.md): `files.list`, thumbnails and `isListed`.
- [The web client](../core/web-client.md): `describeForget` and `describeFile`.
- [The web server](../core/web-server.md): the file route.
- [Events and forgetting](../core/events-and-forgetting.md): what a forget of a code run takes.

## Open choices

- **Uploads and mail attachments on this page.** v1 showed only the files of code runs. The sketch
  shows everything, with a filter by feature, because a list called Files that leaves some out would
  mislead.
