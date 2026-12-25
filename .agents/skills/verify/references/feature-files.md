# files

A file that a code run made stays in nixie, and the assistant sends it into the conversation. The
user opens an image there, and downloads any other file. The Files page lists every file nixie
keeps, the user's own uploads included.

## Sub-features

- download: a file that is no image shows as a button with its name and size, which downloads it.
- image: a PNG, JPEG, GIF or WebP image shows inline. A click opens it full size, in the middle of
  the page under a "Close" button.
- list: the Files page shows each file as a tile, the last saved first, with "Sent to you" on a file
  that the assistant sent. An image shows its thumbnail, and a press on it opens the full size.
- filter: "All", "Images" and "Other files" set the kind in the address, such as
  `/files?kind=image`.
- older-files: the page holds 30 files, and loads 30 more when its end scrolls into view or the user
  presses "Show older files".
- forget: the user forgets a file on the Files page. For a file that a code run wrote, nixie names
  what goes with it, and forgets the whole code run. The mark goes with the file.

## How a user reaches it

- Ask in the conversation for a file, such as a table or a chart. It comes in a message of its own,
  above the reply.
- Open the "Files" page, at `/files`. Press an image's thumbnail to see it full size, or "Download"
  to save any file. Press "Forget", then "Forget for good", to forget it.

## How to drive it

Start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker. Queue a reply that writes a
file and sends it, and send a message as the [chat map](feature-chat.md) says. Then download the
file, and read its row:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv","send":true}' --text 'The table is ready.'
bun verify browser snapshot --until-text 'tides.csv'
bun verify browser click --role button --name 'Download tides.csv'
bun verify db query "select * from files_files"
```

For an image, write one and open it:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAABRElEQVR42u3SQQ0AAAjEsHOCRLyhEBV8SJMqWJbqgTciAYYGQ4OhwdAYGgwNhgZDg6ExNBgaDA2GBkNjaDA0GBoMDYbG0GBoMDQYGgyNocHQYGgwNBgaQ4OhwdBgaDA0hgZDg6HB0BgaDA2GBkODoTE0GBoMDYYGQ2NoMDQYGgwNhsbQYGgwNBgaDI2hwdBgaDA0GBpDg6HB0GBoMDSGBkODocHQYGgMDYYGQ4OhMTQYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6ExtAoYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6HB0BgaDA2GBkNjaDA0GBoMDYbG0GBoMDTcWIghivbvS4fYAAAAAElFTkSuQmCC | base64 -d > out/dot.png","send":true}' --text 'The picture is ready.'
bun verify browser snapshot --until-text 'dot.png'
bun verify browser click --role button --name 'Open dot.png full size'
bun verify browser snapshot
```

To check the filter and the mark, queue a table that nixie doesn't send, and send a message for it:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo north,south > out/wind.csv"}' --text 'I kept the wind table.'
bun verify browser snapshot --until-text 'I kept the wind table.'
```

Then press "Images" on the Files page, load the page again, and see `dot.png` as the only tile.
Under "Other files", see "Sent to you" on `tides.csv` alone, then download it:

```wringer
bun verify browser goto /files
bun verify browser click --role button --name Images
bun verify browser snapshot --until-url 'kind=image'
bun verify browser goto '/files?kind=image'
bun verify browser snapshot --until-text 'dot.png'
bun verify browser click --role button --name 'Other files'
bun verify browser snapshot --until-text 'wind.csv'
bun verify browser click --role button --name 'Download tides.csv'
```

To list a file that the user sent, queue a reply and send any PNG, JPEG, GIF or WebP on this machine
with `bun verify action send-upload --path <path> --text 'Look at this bed.'`.

To load older files, queue a program that writes more than 30, open the page and press End:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && for i in $(seq -w 1 34); do echo $i > out/row-$i.csv; done"}' --text 'The rows are ready.'
bun verify browser press End
bun verify browser snapshot --until-text 'row-34.csv'
```

To forget the code run that wrote a file, find the file's "Forget" on the Files page. Read the
events of the code run and its file before and after, and see `erased` go from 0 to 1:

```wringer
bun verify db query "select kind, erased from events_log where subject_type in ('code.run', 'files.file')"
bun verify browser goto /files
bun verify browser click --role button --name Forget
bun verify browser snapshot --until-text 'forgets the whole code run'
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'nixie keeps no files'
bun verify db query "select kind, erased from events_log where subject_type in ('code.run', 'files.file')"
```

To have a second code run read a file that nixie holds, queue this. The program finds the file in
its working folder, under the name in `path`:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"cat tides.csv","files":[{"path":"tides.csv","file":"<short ID>"}]}' --text 'I read the table.'
```

Read the short ID of each file with
`db query "select short_id from events_short_ids where subject_type = 'files.file'"`.

## Gotchas

- When the Files page lists more than one file, press the file's "Forget" by its ref, because every
  tile has a button of that name. Wait until its tile is gone.
- `send` sends the first file the program wrote. When the program writes none, the turn fails. Read
  why in the `scripted-model.refused` record.
- With `browser click`, you can check that the download started with no error on the page.
  `bun verify` can't open the downloaded file, so say so in `--not-reached`.
- The web client has no way to attach a file to a message, so use `action send-upload`.
