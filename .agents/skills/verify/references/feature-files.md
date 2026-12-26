# files

A file that a code run made stays in nixie, and the assistant sends it into the conversation. The
user opens an image there, and downloads any other file. The Files page shows the files that nixie's
features saved, and leaves out what the user uploaded. The newest code run stands first, with its
files in the order of their paths. The user can filter, open, download and forget them.

## Sub-features

- sent-file: in the conversation, an image shows inline, and any other file is a button with its
  name and size, which downloads it. Its caption stands under it.
- tiles: each file on the Files page has a tile with its name, what made it, its size and
  "Download". An image's tile has a thumbnail, which opens the image full size. "Close" shuts it.
- mark: a file that the assistant sent shows "Sent to you" on its tile.
- filter: "All", "Images" and "Other files" pick what the page lists. The address keeps the choice,
  as in `/files?kind=image`, so a reload does too.
- older: the page loads 30 files at a time, and the next ones as the user scrolls to the end or
  presses "Show older files".
- empty: with no files, the page says "No files yet."
- forget: "Forget" on a tile opens a question, "Keep" closes it, and "Forget for good" forgets the
  file. For a file that a code run wrote, the tile and the question name what goes with it, and
  nixie forgets the whole code run. The page removes the tiles of the forgotten files at once. The
  file's mark goes with it.
- uploads: a photo that the user sent in a message stays off the page. Can't be driven: the
  browser's own file picker chooses the photo.
- task-link: a file that a task made links to the task. Can't be driven: `action script-reply` can't
  queue a code run in a task.

## How a user reaches it

- Ask in the conversation for a file, such as a table or a chart. It comes in a message of its own,
  under the reply.
- Open "Files" in the main navigation, at `/files`.

## How to drive it

Start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker. Open `/files` first, to see "No
files yet." Then queue a reply that writes a table and a picture, and sends the table with a
caption. Send a message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv && echo iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAABRElEQVR42u3SQQ0AAAjEsHOCRLyhEBV8SJMqWJbqgTciAYYGQ4OhwdAYGgwNhgZDg6ExNBgaDA2GBkNjaDA0GBoMDYbG0GBoMDQYGgyNocHQYGgwNBgaQ4OhwdBgaDA0hgZDg6HB0BgaDA2GBkODoTE0GBoMDYYGQ2NoMDQYGgwNhsbQYGgwNBgaDI2hwdBgaDA0GBpDg6HB0GBoMDSGBkODocHQYGgMDYYGQ4OhMTQYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6ExtAoYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6HB0BgaDA2GBkNjaDA0GBoMDYbG0GBoMDTcWIghivbvS4fYAAAAAElFTkSuQmCC | base64 -d > out/wave.png","send":true,"caption":"High and low water"}' --text 'The table is ready.'
bun verify browser snapshot --until-text 'The table is ready.'
bun verify browser click --role button --name 'Download tides.csv'
```

Open the Files page, and see both tiles, with the mark on the table alone. Open the picture, and
filter the page:

```wringer
bun verify browser goto /files
bun verify browser snapshot --until-text 'Sent to you'
bun verify browser click --role button --name 'Open wave.png full size'
bun verify browser click --role button --name Close
bun verify browser goto '/files?kind=image'
bun verify browser snapshot --until-text 'wave.png'
```

To forget the code run, press "Forget" on the filtered page, which has one tile. Read the events of
the code run and its files before and after, and see `erased` go from 0 to 1 on each:

```wringer
bun verify db query "select kind, erased from events_log where subject_type in ('code.run', 'code.send', 'files.file')"
bun verify browser click --role button --name Forget
bun verify browser snapshot --until-text 'forgets the whole code run'
bun verify browser click --role button --name 'Forget for good'
bun verify browser goto /files
bun verify browser snapshot --until-text 'No files yet.'
bun verify db query "select kind, erased from events_log where subject_type in ('code.run', 'code.send', 'files.file')"
```

To see older files load, queue a code run that writes 32 files, and send a message. Then scroll the
page to its end. Expect the file `row-32.csv`, the last by path, which the first 30 leave out:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && for n in $(seq -w 1 32); do echo $n > out/row-$n.csv; done"}' --text 'I wrote the rows.'
bun verify browser goto /files
bun verify browser press End
bun verify browser snapshot --until-text 'row-32.csv'
```

To have a second code run read a file that nixie holds, queue this and send a message. The program
finds the file in its working folder, under the name in `path`:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"cat tides.csv","files":[{"path":"tides.csv","file":"<short ID>"}]}' --text 'I read the table.'
```

Read the short ID of each file with
`db query "select short_id from events_short_ids where subject_type = 'files.file'"`.

## Gotchas

- `send` sends the first file by path that the program wrote. When the program writes none, the turn
  fails. Read why in the `scripted-model.refused` record.
- `browser click` shows that the download started with no error on the page. `bun verify` can't open
  the downloaded file, so say so in `--not-reached`.
- Press "Photos" in the conversation to attach an invented picture. Press "Recording" to attach an
  invented recording, as the [recordings map](feature-recordings.md) says.
- A user attaches a picture or a recording to a message with "Photos" or "Camera". `bun verify`
  can't pick a file, so name that path in `--not-reached`.
