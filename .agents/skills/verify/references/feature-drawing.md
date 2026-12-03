# drawing

Contents: [Journey](#journey), [End state](#end-state).

The user asks for an image, and nixie draws it with the `image.draw` tool. The user asks for one
change, and nixie calls `image.draw` again with `from` set to the first image's ID, which edits that
image. nixie stores each image in the `images` table, and the `image.list` tool lists both. The
conversation page groups the turn's tool calls under "Tools", followed by the number of calls.

Run this journey on `local` only. On `local`, the test build answers each image call with a stub, so
no image provider is called and nothing is billed. `preview` holds only a placeholder image key, so
no image call works there. There, skip this journey and run no `done`. In your reply, list the
feature as not verified on `preview`.

Run this journey once per `up`, because step 3 expects 2 rows in the `images` table. Before you run
it again, even after a failed pass, run `bun verify up --restart` and `bun verify doctor`, which
starts nixie on a new, empty database.

## Journey

1. Sign the browser in, and script the model's next turn. `--draw` queues 4 tool calls: `image.draw`
   with the `prompt`, `image.draw` with the `edit` text as its prompt and `from` set to the first
   image, `image.list`, and `file.send` of the image that the list names last. `--text` queues the
   reply that follows them, so `replies` is 5.

   ```bash
   bun verify use --feature drawing
   bun verify sign-in
   bun verify action script-reply --draw '{"prompt":"A heron standing in a pond at dawn.","edit":"Make the sky pink.","send":true}' --text 'Here are the heron and its pink-sky edit.' --expect-data '{"replies":5}'
   ```

2. Send the message:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Draw me a heron, then make the sky pink.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Draw me a heron, then make the sky pink.' --reply 'Here are the heron and its pink-sky edit.'
   ```

3. Check that nixie stored both images, and that the second came from the first. Both rows have
   `source` `draw`, because an edit is a draw with `from`.

   ```bash
   bun verify db query "select source, parent_id is null as is_root, coalesce(parent_id = (select image_id from images order by created_at, rowid limit 1), 0) as from_first from images order by created_at, rowid" --expect-data '{"rows":[{"source":"draw","is_root":1,"from_first":0},{"source":"draw","is_root":0,"from_first":1}]}'
   ```

4. Open the turn's tool calls on the page. The turn is one collapsed line that holds "image draw:",
   and its tool calls sit in the group "Tools 4". The page shows each image ID, so the snapshot must
   hold both.

   ```bash
   FIRST=$(bun verify db query "select image_id from images order by created_at, rowid" --get 'rows[0].image_id')
   SECOND=$(bun verify db query "select image_id from images order by created_at, rowid" --get 'rows[1].image_id')
   TURN_SNAPSHOT=$(bun verify browser snapshot --until-text 'image draw:' --get snapshot)
   TURN_LINE=$(awk -v text='image draw:' 'index($0, text) && index($0, "[cursor=pointer]") { print; exit }' <<<"$TURN_SNAPSHOT")
   [[ $TURN_LINE =~ \[ref=([a-z0-9]+)\] ]]
   bun verify browser click --ref "${BASH_REMATCH[1]}"
   bun verify browser snapshot --until-text 'group "Tools 4"'
   bun verify browser click --role group --name 'Tools 4'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'A heron standing in a pond at dawn.' --until-text 'Make the sky pink.' --until-text 'image-test-1' --until-text "$FIRST.png" --get snapshot)
   [[ $SNAPSHOT == *"$FIRST"* && $SNAPSHOT == *"$SECOND"* ]]
   bun verify judge 'Under Tools 4 are 4 tool calls in this order, and each shows its input and result. First, image.draw with the heron prompt, with a result whose image is the first image ID, from null, profile openai and model image-test-1. Second, image.draw with the prompt Make the sky pink and from set to the first image ID, with a result whose image is the second image ID, from the first image ID and model image-test-1. Third, image.list with an empty input and an images list of 2 entries, the second image ID first and the first image ID second. Fourth, file.send with the first image ID as its file.'
   bun verify judge 'The Conversation list ends with an item labelled nixie that holds Here are the heron and its pink-sky edit., followed by an image named after the first image ID with .png, with its size under it.'
   ```

## End state

- Step 3: the `images` table holds 2 rows. The second row's `parent_id` is the first row's
  `image_id`.
- The last snapshot of step 4 lists 4 tool calls under "Tools 4", in this order:
  - `image.draw`, with the input `{ "prompt": "A heron standing in a pond at dawn." }`. Its result
    has `"image"` set to the first row's `image_id`, `"from": null`, `"profile": "openai"` and
    `"model": "image-test-1"`.
  - `image.draw`, with the input `{ "prompt": "Make the sky pink.", "from": "<first image_id>" }`.
    Its result has `"image"` set to the second row's `image_id`, `"from"` set to the first row's,
    and `"model": "image-test-1"`.
  - `image.list`, with the input `{}`. Its result has an `images` list of 2 entries. The first
    entry's `image` is the second row's `image_id`, and the second entry's `image` is the first
    row's.
  - `file.send`, with the input `{ "file": "<first image_id>" }`.
- In the same snapshot, the "Conversation" list ends with an item that has the label "nixie" and the
  text "Here are the heron and its pink-sky edit.". An image named `<first image_id>.png` follows
  that item, with its size under it.
