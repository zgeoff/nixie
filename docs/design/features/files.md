# Files page

You see every file that nixie keeps, newest first: what a code run wrote, what you uploaded, and
what another feature saved. You narrow the list to images or to other files. Each file shows where
it came from, and you open it, download it or forget it there.

## The feature in code

The files service is built, and so is a plain page over it. The rest is work in the web client, plus
one option in the API client.

```ts
// The page reads one operation, and only you hold it. Built.
await act('files.list', { kind: 'image', limit: 30 }); // kind: 'image', 'other', or left out for all
// → {
//   files: [{
//     file: 'fle_8d1c', name: 'chart.png', mediaType: 'image/png', bytes: 48210, durationMs: null,
//     savedAtMs: 1767052800000, feature: 'code', threadID: 'tasks/tsk_4f2a',
//     madeWith: { type: 'code.run', id: 'run_22af' }, // what a forget starts from
//   }],
//   next: 41822, // pass it as after for the next page, or null at the end
// }
```

```ts
// The API client. The route already serves the thumbnail.
await openFile(options, 'fle_8d1c'); // built: the whole file
await openFile(options, 'fle_8d1c', { size: 'thumbnail' }); // NEW, libs/contract: a WebP of at most 512 px
```

```tsx
// apps/web/src/features/files/files-page.tsx. The filter lives in the address: /files?kind=image
<FileFilter kind={kind} /> {/* NEW: All, Images, Other files */}
<ul>{files.map((file) => <FileTile file={file} key={file.file} />)}</ul> {/* NEW, in place of FileRow */}
<OlderFiles query={listed} /> {/* NEW: loads once when its end scrolls into view, and on a press */}
```

```ts
// apps/nixie/src/start/build-nixie-capabilities.ts. Built. The starter rule for reads covers both.
'files.open': ['you'],
'files.list': ['you'],
```

The page is wired by `filesModule`, which `apps/web/src/modules/index.ts` already exports.

## What changes from v1, and why

- **The page lists the files of every feature.** v1 listed only what code runs wrote. v2 keeps all
  files in one service, so one list can answer "where is that file?".
- **A forget depends on what made the file.** A file from a code run still takes the whole code run,
  as in v1. Any other file goes alone, because nothing else was made with it.
- **Pictures that the assistant drew stay on the [Images](images.md) page,** as in v1. The images
  feature saves them with `isListed: false`.

Everything else stays as in v1. Three behaviours are easy to miss: the filter survives a reload and
the back button, a thumbnail loads only once its tile scrolls into view, and the page never
navigates to a file's bytes.

### What shouldn't come along

- **The "Sent to you" mark.** v2 keeps no record on the file that the assistant sent it. The mark
  would need a new event, a table and a read, to repeat what the conversation already shows.

## Choices only you can make

- **Does the page list your uploads and mail attachments too?** My pick is yes. A page called Files
  that leaves some out would mislead you, and the list is built this way. The other way is v1's:
  only what code runs wrote.

## The detail a builder needs

### The page

| Part        | What it does                                                                                                                        |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Filter      | Sets `?kind=image` or `?kind=other`. All leaves it out, and so does a value the page doesn't know                                   |
| Tile        | Shows the name, the type after the slash, the size, when it was saved and where it came from. An image has its thumbnail above them |
| Open        | Shows an image in full size, through `SentFile`. Only an image has it                                                               |
| Download    | Fetches the bytes with `openFile` and saves them under the file's name                                                              |
| Forget      | Lists what goes and what stays, then asks once. Built in `describe-file-forget.ts`                                                  |
| Next page   | Loads 30 more when the end scrolls into view, once for each page. The button stays, for a load that failed and for a keyboard       |
| Empty lists | "nixie keeps no files.", "No images here." or "No other files here.", by the filter                                                 |

Where a file came from is a line from each web module's `describeFile`, so the files module names no
other feature. Tasks says "From the task “Seed order”". Its link goes to the list of tasks until
[tasks](tasks.md) has a page for each task.

A file whose record is damaged shows with no name and can still be forgotten. An image that doesn't
decode shows its name and type with no thumbnail, and downloads.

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
forget are built. These steps are left:

1. Add the `size` option to `openFile` in `libs/contract`.
2. Put a `Thumbnail` that loads once it is seen in `apps/web/src/system/`, because the Images page
   needs the same one.
3. Replace the row with the tile, and add Download, the filter, its empty texts and the load on
   scroll.

Carry these v1 tests across:

- `apps/web/src/routes/files.browser.test.ts`: the filter in the address, the download, the next
  page on scroll and on a press, and every tile of a forgotten code run going at once.
- `modules/connectors/src/code/list-code-files.test.ts`: check that the tests of `files.list` cover
  its order, its cursor and its filters. Leave out the case for the sent mark.

`bun verify` proves it on the local build with these journeys, added to the
[files map](../../../.agents/skills/verify/references/feature-files.md):

1. One code run writes `tides.csv` and `dot.png`. Open `/files`, choose Images, reload, and see only
   `dot.png` with its thumbnail.
2. Choose Other files and download `tides.csv`.
3. Forget `dot.png`. The page names both files first, and then both are gone.
