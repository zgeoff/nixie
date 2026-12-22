# files

A file that a code run made stays in nixie, and the assistant sends it into the conversation. The
user opens an image there, and downloads any other file.

## Sub-features

- download: a file that is no image shows as a button with its name and size, which downloads it.
- image: a PNG, JPEG, GIF or WebP image shows inline. A click opens it full size, in the middle of
  the page under a "Close" button.
- forget: the user forgets the message that holds the file. The file itself goes with the code run,
  as the [code map](feature-code.md) says.

## How a user reaches it

- Ask in the conversation for a file, such as a table or a chart. It comes in a message of its own,
  above the reply.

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

## Gotchas

- `send` sends the first file the program wrote. When the program writes none, the turn fails. Read
  why in the `scripted-model.refused` record.
- `browser click` shows that the download started with no error on the page. `bun verify` can't open
  the downloaded file, so say so in `--not-reached`.
- A user can't attach a file to a message in the web client.
