# drive

With a connected Google account, the assistant searches and reads the account's files and folders,
lists a folder's files, and makes a file, with the `drive` tools. Each result that holds a file's
name or text counts as outside content. A new file is private to the account and reaches no one, so
nixie makes it without a card.

## Sub-features

- read: `drive.search` and `drive.read` return the files, marked as outside content. A Google Doc
  reads as Markdown.
- list: `drive.search` on a folder lists the folder's files.
- create: `drive.create` makes a private file and runs with no card.

## How a user reaches it

- Connect a Google account on the connections page, as the `google-connections` map says.
- Ask in the conversation for a file.

## How to drive it

Connect the fake Google account first. It holds one Google Doc, "Trip plan". Queue a reply that
searches and makes a file, send a message as the `chat` map says, and read what the model got and
what the fake Drive holds:

```wringer
bun verify action script-reply --text 'The file is made.' --drive-create '{"query":"plan","name":"Packing list","text":"Passport and charger."}'
bun verify model received --text 'Trip plan'
bun verify db query "select json_extract(payload, '$.status') as status from records where kind = 'action.outcome' and json_extract(payload, '$.tool') = 'drive.create'"
bun verify drive files --name 'Packing list' --text 'Passport and charger.'
```

## Gotchas

- `drive files` lists every file the fake holds, "Trip plan" included, so match a file by its name.
