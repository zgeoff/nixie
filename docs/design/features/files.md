# Files page

You see the files that nixie made or fetched, newest first: what a code run wrote, what came off the
computer, and what another feature saved. You narrow the list to images or to other files. Each file
shows where it came from, and you open it, download it or forget it there.

## The whole feature in code

The files service is built, and so is a plain page over it. The rest is work in the web client, and
in the code feature for the mark.

```ts
// The page reads one operation, and only you hold it. Built.
await act('files.list', { kind: 'image', limit: 30 }); // kind: 'image', 'other', or left out for all
// → {
//   files: [{
//     file: 'fle_8d1c', name: 'chart.png', mediaType: 'image/png', bytes: 48210, durationMs: null,
//     savedAtMs: 1767052800000, feature: 'code', threadID: 'tasks/tsk_4f2a',
//     madeWith: { type: 'code.run', id: 'exe_22af' }, // what a forget starts from
//   }],
//   next: 41822, // pass it as after for the next page, or null at the end
// }
```

```ts
// The API client. The route already serves the thumbnail.
await openFile(options, 'fle_8d1c'); // built: the whole file
await openFile(options, 'fle_8d1c', { size: 'thumbnail' }); // NEW, in the web client
```

```tsx
// apps/web/src/features/files/files-page.tsx. The filter lives in the address: /files?kind=image
<FileFilter kind={kind} /> {/* NEW: All, Images, Other files */}
<ul>{files.map((file) => <FileTile file={file} key={file.file} />)}</ul> {/* NEW, in place of FileRow */}
<OlderFiles query={listed} /> {/* NEW: loads once when its end scrolls into view, and on a press */}
```

```ts
// The "Sent to you" mark. NEW, from the code feature's web module, through markFiles. Its
// code.send-file is the one way to send a file.
await act('code.read-sent', { fileIDs: ['fle_8d1c', 'fle_2m5n'] }); // → { sent: ['fle_8d1c'] }
```

## What changes from v1, and why

- **The page lists the files of every feature.** v1 lists what code runs wrote, files copied off the
  computer and saved mail attachments. v2 keeps all files in one service, so the page shows what any
  feature saves. As in v1, your own uploads stay off it.
- **A forget depends on what made the file.** A file from a code run still takes the whole code run,
  as in v1. Any other file goes alone, because nothing else was made with it. In v2 each file has an
  ID of its own and names what made it.
- **A tile goes when its file is forgotten anywhere.** v1 reads the list again only after a forget
  on this page. Every page of v2 follows the same feed of changes.
- **Pictures that the assistant drew stay on the [Images](images.md) page,** as in v1. The images
  feature saves them with `isListed: false`.

Everything else stays as in v1. These behaviours are easy to miss:

- The filter survives a reload and the back button.
- PNG, JPEG, GIF and WebP stand under Images. Every other type, SVG included, stands under Other
  files.
- A thumbnail loads only once its tile scrolls into view, and a press on it opens the full size.
- A tile says "Sent to you" when the assistant sent you the file.
- A tile from a code run says, before you press anything, that a forget takes the whole code run.
- The files of one code run stand in the order of their paths, and the newest code run is first.
- The page never navigates to a file's bytes.

## The detail a builder needs

### The wiring

```ts
// apps/nixie/src/start/build-nixie-capabilities.ts. The starter rule for reads covers all three.
'files.open': ['you'], // built
'files.list': ['you'], // built
'code.read-sent': ['you'], // NEW
```

The page is wired by `filesModule`, which `apps/web/src/modules/index.ts` already exports.

### The page

| Part        | What it does                                                                                                                                                                                          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filter      | Sets `?kind=image`, for PNG, JPEG, GIF and WebP, or `?kind=other`, for the rest. All leaves it out, and so does a value the page doesn't know                                                         |
| Tile        | Shows the name, the type after the slash, the size, when it was saved and where it came from. A PNG, JPEG, GIF or WebP has its thumbnail above them                                                   |
| Open        | A press on the thumbnail reads the whole file and shows it over the page. The thumbnail is a button named after the file, so a keyboard opens it too. An image with no thumbnail has nothing to press |
| Download    | Fetches the bytes with `openFile` and saves them under the file's name                                                                                                                                |
| Forget      | Says that the whole code run goes, then asks once                                                                                                                                                     |
| Next page   | Loads 30 more when the end scrolls into view, once for each page. The button stays, for a load that failed and for a keyboard                                                                         |
| Empty lists | "No files yet. Files appear here when nixie runs code that writes them, copies one off the computer or saves an attachment.", "No images match." or "No other files match.", by the filter            |

Where a file came from is a line from each web module's `describeFile`, and its mark comes from
`markFiles` (NEW, in the [web client](../core/web-client.md#the-list-of-pages)). So the files module
names no other feature. The code module gives the mark, and the forget of a whole code run. Tasks
says "From the task “Seed order”". Its link goes to that task's page in [tasks](tasks.md),
`/tasks/$taskID`.

`files.list` leaves out a file whose record is damaged, as in v1, so a page can hold fewer than 30
files and still have a next one. It leaves out what you uploaded. An image that doesn't decode shows
its name and type with no thumbnail, and downloads.

### The mark and the order

`code.send-file` also appends `code.file-sent`, about a new `code.send`, a subject that
`modules/code` declares for this. The event has the file's ID in the clear and nothing sealed. It
copies what the message copies, the code run or the file, so the mark goes with it. A `code_sends`
table holds the IDs. The page asks `markFiles` once for each 30 files that it loads, and the code
module answers from `code.read-sent`. An app with no code feature shows no mark.

`files.list` puts the last saved file first, so `code.run` saves its files in the reverse order of
their paths. The result that the assistant reads keeps them in path order.

The import from v1 does both for old files: it writes the files of each code run from last to first,
and a `code.file-sent` for each send in v1. That event copies the code run and names no record of
v1, so a forget of the code run keeps v1's own record of the send.

### When something arrives in the middle

- **A file is forgotten while its tile shows.** The page watches `events.erased` and reads the list
  again, so the tile goes. An open that was on its way says "The file is gone."
- **A forget of a code run takes files on other pages of the list.** Each loaded page is read again,
  so every tile of the code run goes.
- **You change the filter while a page loads.** Each filter has its own query, so a late answer
  never lands in the other list.

The assistant has no tool for this list. It reaches a file by the ID that it read in its thread.

## How it's built

The service, its operations, the file route with thumbnails, the plain list, the origins and the
forget are built. The page waits for the web client's
[thumbnails](../core/web-client.md#thumbnails). The [Images](images.md) page uses both too. These
steps are left:

1. In `modules/code`: record each sent file, add `code.read-sent`, and save a code run's files from
   last to first. Do the same in its `src/import/build-code-import-events.ts`.
   [Code runs](scripts.md) holds the detail.
2. In `modules/files`: change `files.list`, which is built. It leaves out your uploads and damaged
   files, unless the read names a `file` or `madeWith`, because the forget of a message and the
   names on cards look single files up. `kind: 'image'` means PNG, JPEG, GIF and WebP alone.
3. In the code feature's web module: add `markFiles`.
4. Replace the row with the tile, and add Download, the filter, its empty texts and the load on
   scroll.

Carry these v1 tests across:

- `apps/web/src/routes/files.browser.test.ts`: the filter in the address, the download, the next
  page on scroll and on a press, and every tile of a forgotten code run going at once.
- `modules/connectors/src/code/list-code-files.test.ts`: check that the tests of `files.list` cover
  its order, its cursor and its filters. The case for the sent mark goes to `code.read-sent`.

`bun verify` proves it on the local build with these journeys, added to the
[files map](../../../.agents/skills/verify/references/feature-files.md):

1. One code run writes `tides.csv` and `dot.png`. Open `/files`, choose Images, reload, and see only
   `dot.png` with its thumbnail.
2. Have the assistant send `tides.csv`. Choose Other files, see "Sent to you" on it, and download
   it.
3. Forget `dot.png`. The page names both files first, and then both are gone.
