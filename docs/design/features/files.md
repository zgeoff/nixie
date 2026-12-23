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
{ kind: 'image', limit: 40, after: 'fle_3k9a' } // NEW; kind is 'image', 'other' or left out
// => {
//   files: [{
//     file: 'fle_8d1c', name: 'chart.png', mediaType: 'image/png', bytes: 48210,
//     durationMs: null, savedAtMs, feature: 'code', threadID: 'thr_main',
//     madeWith: { type: 'code.run', id: 'run_22af' },
//   }],
//   next: 'fle_71bb',
// }
```

- `madeWith` is the first subject that the save named in `copies`, or null for an upload. The
  service reads it from the saved event and never learns what a code run is.
- The list leaves out staged, dropped and forgotten files, and files that a feature saved as its own
  working parts:

```ts
await files.save(tx.wired, staged, { copies: [project], isListed: false }); // NEW
```

- The store's tables hold no file name, because a name can hold your words. The list opens the
  sealed event of each file on the page it returns.

## Opening and saving

The page calls `files.open`, then reads the bytes from the web route. Both exist. A thumbnail uses
the same route, so a page of large pictures reads each one in full. Uploaded pictures are already
shrunk.

## Forgetting from the page

Forgetting a code run takes its files, and forgetting a file alone leaves the run. So the page asks
the feature that made the file what to forget, and says so first:

```ts
// The code feature's web module, asked with the file's madeWith.
describeForget: (subject) => { lines: readonly string[]; forget: readonly SubjectRef[] } | null, // NEW
// => { lines: ['This forgets the whole code run: its output and its 3 files.'], forget: [run] }
```

- An upload has no `madeWith`, so the file is forgotten alone.
- When no module answers for a `madeWith`, the page forgets the file alone and says that the rest
  stays.
- A file that a message or a note still names shows there as forgotten.
- When the forget is running and you open the file, the page says "The file is gone."

## The assistant's side

The assistant has no tool for this list. It reaches a file by the ID it read in the thread, and
`code.send-file` sends one to you. Whether a file was sent is the code feature's fact, which its web
module adds to the tile.

## Needs from the core

- **Files:** `files.list`, for you alone, with `feature`, `madeWith` and paging.
- **Files:** `isListed: false` on a save.
- **Web client:** the hook that says what a forget takes, and a hook where a feature adds a line to
  a file's tile.

```ts
describeFile: (file) => { label: string; href?: string } | null, // NEW
```

## Open choices

- **Uploads and mail attachments on this page.** v1 showed only the files of code runs. The sketch
  shows everything, with a filter by feature, because a list called Files that leaves some out would
  mislead.
