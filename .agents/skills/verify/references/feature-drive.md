# drive

With a connected Google account, the assistant searches and reads the account's files and folders,
lists a folder's files, and makes a file, with the `drive` tools. A new file is private to the
account and reaches no one, so nixie makes it without a card.

## Sub-features

- read: `drive.search` and `drive.read` return the files, marked as outside content. A Google Doc
  reads as Markdown.
- list: `drive.search` on a folder lists the folder's files.
- create: `drive.create` makes a private file and runs with no card.

## How a user reaches it

- Connect a Google account, as the [google-connections map](feature-google-connections.md) says.
- Ask in the conversation for a file.

## How to drive it

Connect the account first. It holds one Google Doc, "Trip plan". Read how many model requests hold
its name. Queue a reply that searches and makes a file, send a message as the
[chat map](feature-chat.md) says, and read what the model got and what the fake Drive holds:

```wringer
bun verify model received --text 'Trip plan'
bun verify action script-reply --text 'The file is made.' --drive-create '{"query":"plan","name":"Packing list","text":"Passport and charger."}'
bun verify model received --text 'Trip plan'
bun verify drive files
```

The search reached the model when `data.requests` grew since the first read, and `data.files` holds
"Packing list" with the text you queued.

## Gotchas

- `drive files` lists every file the fake holds, "Trip plan" included, so find yours by its name.
