# images

The assistant draws and edits images, and nixie stores each one. The images page lists the stored
images, newest first, and shows only the pinned ones until the user ticks "Show all". A tap on an
image opens a lightbox with its name, its prompt, when it was made and, for an edit, a link to the
image it was edited from. A forget in the lightbox takes the whole image: its picture, its prompt
and its name.

## Sub-features

- list: `/images` shows the heading "Images" and the checkbox "Show all". With no pinned image, it
  says "No image is pinned. The assistant pins an image when you ask it to. Tick Show all to see
  every image.". "Show all" adds `?all=true` and lists a button "Open <short ID>" per image.
- lightbox: the dialog shows the picture, the prompt, "Made <time>", "Edited from <short ID>" for an
  edit, "Close" and "Forget".
- forget: "Forget", then "Forget for good", erases the image and shows "Forgotten" with the state of
  the key backups. The image leaves the list.

## How a user reaches it

- Open "Images" in the main navigation.
- Ask in the conversation to draw or edit an image.

## How to drive it

The local test build answers each image call with a stub, so no image provider is called. Queue a
reply that draws an image and edits it, send a message as the `chat` map says, and read the two
images:

```wringer
bun verify action script-reply --draw '{"prompt":"A heron standing in a pond at dawn.","edit":"Make the sky pink."}' --text 'The heron and its edit are in the gallery.'
bun verify db query "select image_id, parent_id from images order by created_at desc, rowid desc limit 2"
bun verify browser goto /images
bun verify browser check --role checkbox --name 'Show all'
```

Open the edit by its short ID from the query, as
`browser click --role button --name 'Open <short ID>'`. Follow the "Edited from" link, then forget
that image:

```wringer
bun verify browser click --role button --name Forget
bun verify browser click --role button --name 'Forget for good'
bun verify browser snapshot --until-text 'Forgotten'
bun verify browser goto '/images?all=true'
```

## Gotchas

- A forgotten image keeps its row in `images`, with its keys erased. Judge the forget by the list
  and by the `erasure.finished` records, not by a count of rows.
- `preview` holds only a placeholder image key, so no image call works there.
