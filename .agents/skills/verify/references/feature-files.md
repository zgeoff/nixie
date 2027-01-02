# files

A file that a code run made stays in nixie, and the assistant sends it into the conversation. The
user opens an image there, and downloads any other file. The Files page shows the files that nixie's
features saved, and leaves out what the user uploaded. The newest code run stands first, with its
files in the order of their paths. The user can filter, open, download and forget them.

Contents · [Sub-features](#sub-features) · [How a user reaches it](#how-a-user-reaches-it) ·
[How to drive it](#how-to-drive-it) · [Gotchas](#gotchas)

## Sub-features

- sent-file: in the conversation, an image shows inline, and any other file is a button with its
  name and size, which downloads it. Its caption stands under it.
- layout: switch between "List" and "Grid". Download a file or open a thumbnail at full size. Follow
  "View in Yap" to the source thread. Find "Sent to you" on a file the assistant sent.
- filter: type part of the name or file type in "Find a file". Try "Sort files". Both apply to the
  files you loaded. Open `/files?kind=image` and press "Show all files" to clear the filter.
- recent: in Yap, press "Show what nixie is doing" and open "Recent files". Open a picture or
  download another file in one press. With no files, check that "Recent files" is missing.
- older: the page loads 30 files at a time, and the next ones as the user scrolls to the end or
  presses "Show older files".
- empty: with no files, the page says "No files yet."
- forget: open the file's actions and choose "Forget". Press "Keep" to cancel or "Forget for good"
  to erase the file. Check that you can still read the run and its other files.
- uploads: attach any file type in chat. A file sent by the user stays off the Files page. Chat
  keeps the received bytes. The browser converts HEIC to JPEG before upload. To test a photo, queue
  a reply and send a photo with
  `bun verify action send-upload --path '<photo>' --text 'Here is the pier.'`.
- between threads: pass a file ID in `files` on `threads_create` or `threads_send`. Use a file the
  user sent or the sending agent made, then open it in the destination thread.

## How a user reaches it

- Ask in the conversation for a file, such as a table or a chart. It comes in a message of its own,
  under the reply.
- Open "Files" in Stuff at `/files`.
- Press "+" in chat, then "File" to attach a file. Use "Photos", "Camera" or "Recording" to pick
  media.

## How to drive it

Start the test build with `NIXIE_VERIFY_CODE=1`, which needs Docker. Open `/files` first, to see "No
files yet." Then queue a reply that writes a table and a picture, and sends the table with a
caption. Send a message as the [chat map](feature-chat.md) says:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && echo high,low > out/tides.csv && echo iVBORw0KGgoAAAANSUhEUgAAAPAAAACgCAIAAAC9uXYyAAABRElEQVR42u3SQQ0AAAjEsHOCRLyhEBV8SJMqWJbqgTciAYYGQ4OhwdAYGgwNhgZDg6ExNBgaDA2GBkNjaDA0GBoMDYbG0GBoMDQYGgyNocHQYGgwNBgaQ4OhwdBgaDA0hgZDg6HB0BgaDA2GBkODoTE0GBoMDYYGQ2NoMDQYGgwNhsbQYGgwNBgaDI2hwdBgaDA0GBpDg6HB0GBoMDSGBkODocHQYGgMDYYGQ4OhMTQYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6ExtAoYGgwNhgZDY2gwNBgaDA2GxtBgaDA0GBoMjaHB0GBoMDQYGkODocHQYGgwNIYGQ4OhwdBgaAwNhgZDg6HB0BgaDA2GBkNjaDA0GBoMDYbG0GBoMDTcWIghivbvS4fYAAAAAElFTkSuQmCC | base64 -d > out/wave.png","send":true,"caption":"High and low water"}' --text 'The table is ready.'
bun verify browser snapshot --until-text 'The table is ready.'
bun verify browser click --role button --name 'Download tides.csv · 9 B'
```

Check that only the table says "Sent to you". Switch layouts, then open the picture and filter the
list.

```wringer
bun verify browser goto /files
bun verify browser snapshot --until-text 'Sent to you'
bun verify browser click --role button --name Grid
bun verify browser click --role button --name 'Open wave.png full size'
bun verify browser click --role button --name Close
bun verify browser goto '/files?kind=image'
bun verify browser snapshot --until-text 'wave.png'
```

Keep both short IDs from the same code run (`made_with_id`). Forget the picture on the filtered
page. Compare both files' events before and after to check which contents nixie erased. Check that
the full list still shows the table with "Sent to you".

```wringer
bun verify db query "select made_with_id, short_id, media_type, bytes from files_files join events_short_ids on subject_id = file_id where subject_type = 'files.file' and made_with_type = 'code.run' order by saved_seq desc"
bun verify db query "select seq, subject_type, short_id, kind, erased, payload is null as is_empty from events_log join events_short_ids using (subject_type, subject_id) where subject_type in ('code.run', 'code.send', 'files.file') order by seq"
bun verify browser click --role button --name 'Actions for wave.png'
bun verify browser press Enter
bun verify browser snapshot --until-text 'Forget for good'
bun verify browser click --role button --name 'Forget for good'
```

Return to Files. Look for the table and compare the erased events.

```wringer
bun verify browser goto /files
bun verify browser snapshot --until-text 'tides.csv'
bun verify db query "select seq, subject_type, short_id, kind, erased, payload is null as is_empty from events_log join events_short_ids using (subject_type, subject_id) where subject_type in ('code.run', 'code.send', 'files.file') order by seq"
```

To check that the table's bytes survived, queue a reply with the table's short ID and send a
message. Look for the table's contents in the program's output in `bun verify model input`. Queue it
with
`bun verify action script-reply --code-run '{"language":"bash","program":"cat tides.csv","files":[{"path":"tides.csv","file":"<short ID>"}]}' --text 'I read the table.'`.

To check a chat upload, queue a reply and use
`bun verify action send-upload --path '<file path>' --text 'Here is the inventory.'` with a small
table. Find the attachment in the conversation and open its download. Read its file ID in
`model input`. Use the table-reading example with that ID to check that the assistant can read it.
Ask for the same file from background work to check access across threads.

To see older files load, queue a code run that writes 32 files, and send a message. Then scroll the
page to its end. Expect the file `row-32.csv`, the last by path, which the first 30 leave out:

```wringer
bun verify action script-reply --code-run '{"language":"bash","program":"mkdir -p out && for n in $(seq -w 1 32); do echo $n > out/row-$n.csv; done"}' --text 'I wrote the rows.'
bun verify browser goto /files
bun verify browser press End
bun verify browser snapshot --until-text 'row-32.csv'
```

## Gotchas

- `send` sends the first file by path that the program wrote. When the program writes none, the turn
  fails. Read why in the `scripted-model.refused` record.
- Use `browser click` to check that the download starts without an error on the page. Name opening
  the downloaded file in `--not-reached` because `bun verify` cannot open it.
- Name the picker and browser HEIC conversion in `--not-reached` because browser commands cannot
  pick a file. Use `action send-upload` to check what happens after the user picks one.
- Use a small file for the upload. Chat takes up to 50 MiB per general file, with no count limit for
  general files. Pictures and recordings keep their own limits.
