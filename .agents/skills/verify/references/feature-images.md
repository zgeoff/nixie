# images

The assistant draws a picture, or changes one, at a provider that the user connected. nixie keeps
each picture in one library, which the user browses on the Images page.

## Sub-features

- list: switch between "Pinned" and "All images". With pictures in two months, try "Jump to month".
- open: press a picture and use the left and right arrow keys to move between loaded pictures. Close
  the viewer and check which tile has focus. Open an edit and follow "Edited from" to its original.
- forget: in "Image actions", press "Forget" and then "Forget for good". Check that an edit still
  opens and that the link to its original says "Forgotten".
- retry: after a failed read, or when only the picture failed to load, press "Try again". Check that
  a missing image offers no retry.
- In Drawing settings, the user chooses an account for each profile and grants permission for
  pictures separately. The same model can use two accounts in different profiles.
- models: "Add model" opens a catalogue that the user searches and filters. Each model the user adds
  becomes a profile. "Make it the default" and "Remove" are under "Actions for" each profile but the
  default. The page shows each model's catalogue price or "Price unknown", and the user can't edit
  it.
- photo: the assistant asks before a photo of the user's goes to a provider. The approval card shows
  the photo.

## How a user reaches it

- Ask in the conversation for a picture, or for a change to one.
- Open "Images" in Stuff to browse pictures.
- Open "Drawing settings" in Tinker to choose models, and "Model providers" to connect accounts.

## How to drive it

On `local`, [connect an account](feature-models.md#connect-an-account) for OpenAI API and allow
pictures. Use a made-up key. In "Drawing settings", press "Edit" on the default profile. Choose its
account by ref and press "Save". Reload and check the selection.

```wringer
bun verify browser goto /drawing-settings
bun verify browser snapshot --until-text 'Drawing settings'
```

Have the assistant draw a picture, edit it and pin the edit.

```wringer
bun verify action script-reply --draw '{"prompt":"A heron in a pond","edit":"Make the sky stormy","pinAs":"Storm"}' --text 'The heron is on your page.'
bun verify browser goto /
bun verify browser type --role textbox --name Message --value 'Draw me a heron, then a storm.'
bun verify browser click --role button --name Send
bun verify browser snapshot --until-text 'The heron is on your page.'
bun verify browser goto '/images?all=true'
bun verify browser click --role link --name 'Open Storm'
```

To draw at Google, choose a Gemini account for the "google" profile. Add `"profile":"google"` to the
JSON of `--draw`. Try another profile on a second account with pictures off. Check the refusal in
`model input` and the account behind each charge.

```wringer
bun verify db query "select json_extract(clear,'$.inference') as account, json_extract(clear,'$.micros') as micros from events_log where kind='spending.charged' order by seq desc limit 5"
```

For Venice, connect an account, allow pictures and press "Add model". Choose the Venice account
above the catalogue. Search the list and press "Add" by ref.

```wringer
bun verify browser type --label 'Search models' --value 'z-image'
bun verify browser snapshot
```

Pass the added profile's name as `profile` in `--draw`. Leave out `edit` for a model that can only
generate a picture.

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
