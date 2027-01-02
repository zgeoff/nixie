# images

The assistant draws a picture, or changes one, at a provider that the user connected. nixie keeps
each picture in one library, which the user browses on the Images page.

## Sub-features

- list: switch between "Pinned" and "All images". With pictures in two months, try "Jump to month".
- open: press a picture and use the left and right arrow keys to move between loaded pictures. Close
  the viewer and check which tile has focus. Open an edit and follow "Edited from" to its original.
- forget: in "Image actions", press "Forget" and then "Forget for good". Check that an edit still
  opens and that the link to its original says "Forgotten".
- retry: after a failed read, press "Retry image". If only the picture failed to load, press "Retry
  picture". Check that a missing image offers neither action.
- settings: the user saves a key for OpenAI, Google Gemini or Venice on "Drawing settings".
- models: "Add model" opens a catalogue that the user searches and filters. Each model the user adds
  becomes a profile, and the user presses the star on a profile to make it the default. The page
  shows each model's catalogue price or "Price unknown", and the user can't edit it.
- photo: the assistant asks before a photo of the user's goes to a provider. The approval card shows
  the photo.

## How a user reaches it

- Ask in the conversation for a picture, or for a change to one.
- Open "Images" in Stuff to browse pictures.
- Open "Drawing settings" in Tinker to connect providers and choose models.

## How to drive it

The assistant has no tool for drawing until you save a provider's key. A stand-in draws every
picture on `local`, so any key works. Saving a key takes a passkey, so add a passkey first, as the
[sign-in map](feature-sign-in.md) says. Then open the page, and save a key under "OpenAI", with the
refs of the field "API key" and its "Save" from the snapshot:

```wringer
bun verify browser goto /drawing-settings
bun verify browser snapshot --until-text 'Drawing settings'
```

Then have the assistant draw a picture, edit it, and pin the edit:

```wringer
bun verify action script-reply --draw '{"prompt":"A heron in a pond","edit":"Make the sky stormy","pinAs":"Storm"}' --text 'The heron is on your page.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Draw me a heron, then a storm.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron is on your page.'
bun verify browser goto '/images?all=true'
bun verify browser click --role link --name 'Open Storm'
```

To draw at Google, connect it on the page, and add `"profile":"google"` to the JSON of `--draw`.

To draw at Venice, connect it on the page, then add a model from the catalogue:

```wringer
bun verify browser click --role button --name 'Add model'
bun verify browser type --label 'Search models' --value 'z-image'
bun verify browser click --role button --name Add
bun verify browser snapshot --until-text 'venice-z-image-turbo'
```

Then add `"profile":"venice-z-image-turbo"` to the JSON of `--draw`, and leave out `edit`, because
this model can't edit a picture.

To see the card for a photo, queue a reply and send a photo. Then look up the photo's short ID, with
the `data.file` that `send-upload` printed as `<file>`:

```wringer
bun verify action script-reply --text 'I have your fence.'
bun verify action send-upload --path '<path>' --text 'My fence.'
bun verify db query "select short_id from events_short_ids where subject_type = 'files.file' and subject_id = '<file>'"
bun verify action script-reply --draw '{"file":"<short_id>","edit":"Make it a cartoon"}' --text 'Your cartoon is on the page.'
```

Send another message in the conversation, such as "Make it a cartoon", and answer the card as the
[approvals map](feature-approvals.md) says.

## Gotchas

- The stand-in draws one plain colour for a new picture, and another for an edit.
- The user can't draw, name, pin or unpin on the page. Only the assistant does.
- A forgotten picture keeps its row in `images_images`, with `is_forgotten` set.
- A preview has no stand-in, so a drawing there needs a real key and costs money.
