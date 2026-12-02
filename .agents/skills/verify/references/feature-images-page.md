# images-page

Contents: [Journey](#journey), [End state](#end-state).

The images page at `/images` lists the stored images, newest first. It shows pinned images until the
user ticks "Show all". A tap on an image opens a lightbox with its name, its prompt, when it was
made and, for an edit, a link to the image it was edited from. A forget in the lightbox takes the
whole image: its picture, its prompt and its name.

Run this journey on `local` only. On `local`, the test build answers each image call with a stub, so
no image provider is called and nothing is billed. `preview` holds only a placeholder image key, so
no image call works there. On `preview`, skip this journey and run no `done`. In your reply, list
the feature as not verified on `preview`.

Before you start:

- Run this journey once per `up`. It may run after [drawing](feature-drawing.md), which leaves 2
  images of its own: the journey reads only the 2 newest rows of the `images` table.
- Before you run the journey again, even after a failed pass, run `bun verify up --restart` and
  `bun verify doctor`. `up --restart` starts nixie on a new, empty database.

## Journey

1. Record every later command of this journey under this feature, and sign the browser in. Then
   script the model's next turn. `--draw` queues 2 `image.draw` calls, a new image and an edit of
   it, then an `image.list` call, and `--text` queues the reply that follows them. Neither image is
   pinned, so the page shows none until "Show all".

   ```bash
   bun verify use --feature images-page
   bun verify sign-in
   bun verify action script-reply --draw '{"prompt":"A heron standing in a pond at dawn.","edit":"Make the sky pink."}' --text 'The heron and its edit are in the gallery.'
   ```

2. Send the message, and check that nixie stored both images. The message adds exactly 2 rows. The
   newest row is the edit, and its `parent_id` is the other row's `image_id`.

   ```bash
   BEFORE=$(bun verify db query "select count(*) as n from images" --get 'rows[0].n')
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Draw a heron for the gallery, then make the sky pink.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Draw a heron for the gallery, then make the sky pink.' --reply 'The heron and its edit are in the gallery.'
   bun verify db query "select (select count(*) from images) - $BEFORE as added, a.parent_id = b.image_id as linked from (select * from images order by created_at desc, rowid desc limit 1) a, (select * from images order by created_at desc, rowid desc limit 1 offset 1) b" --expect-data '{"rows":[{"added":2,"linked":1}]}'
   ```

3. Open the images page, and tick "Show all". The page holds the 2 images of the journey, and the
   images of any earlier journey.

   ```bash
   IMAGES_QUERY="select image_id from images order by created_at desc, rowid desc limit 2"
   SECOND=$(bun verify db query "$IMAGES_QUERY" --get 'rows[0].image_id')
   FIRST=$(bun verify db query "$IMAGES_QUERY" --get 'rows[1].image_id')
   bun verify browser goto /images
   bun verify browser snapshot --until-text 'heading "Images"' --until-text 'checkbox "Show all"' --until-text 'No image is pinned' --until-no-text '"Show all" [checked]' --until-no-text 'button "Open ' --until-no-text 'Loading images'
   bun verify browser check --role checkbox --name 'Show all'
   bun verify browser snapshot --until-text '"Show all" [checked]' --until-text "button \"Open $FIRST\"" --until-text "button \"Open $SECOND\"" --until-no-text 'No image is pinned' --until-no-text 'Loading images'
   ```

4. Open the second image, which is the edit, and follow its edit link:

   ```bash
   IMAGES_QUERY="select image_id from images order by created_at desc, rowid desc limit 2"
   SECOND=$(bun verify db query "$IMAGES_QUERY" --get 'rows[0].image_id')
   FIRST=$(bun verify db query "$IMAGES_QUERY" --get 'rows[1].image_id')
   bun verify browser click --role button --name "Open $SECOND"
   bun verify browser snapshot --until-text 'dialog' --until-text 'Make the sky pink.' --until-text 'Edited from'
   bun verify browser click --role link --name "$FIRST"
   bun verify browser snapshot --until-text 'A heron standing in a pond at dawn.' --until-no-text 'Edited from'
   bun verify browser screenshot
   bun verify judge 'The lightbox shows the first image with its prompt and no Edited from link.'
   ```

5. Forget the first image from its lightbox, and check what is left. The query counts only the
   erasures recorded after the Forget. The erasures are the image, its call record, its result
   record, and the result of the `image.list` call that `--draw` queues, which quotes the image's
   prompt.

   ```bash
   IMAGES_QUERY="select image_id from images order by created_at desc, rowid desc limit 2"
   SECOND=$(bun verify db query "$IMAGES_QUERY" --get 'rows[0].image_id')
   FIRST=$(bun verify db query "$IMAGES_QUERY" --get 'rows[1].image_id')
   SEQ=$(bun verify db query "select coalesce(max(sequence), 0) as s from records" --get 'rows[0].s')
   bun verify browser click --role button --name Forget
   bun verify browser click --role button --name 'Forget for good'
   bun verify browser snapshot --until-text 'Forgotten' --until-text 'Key backups'
   bun verify db query "select json_extract(payload, '$.kind') as target, count(*) as finished from records where kind = 'erasure.finished' and sequence > $SEQ group by target order by target" --expect-data '{"rows":[{"target":"image","finished":1},{"target":"record","finished":3}]}'
   bun verify browser goto '/images?all=true'
   bun verify browser snapshot --until-text "button \"Open $SECOND\"" --until-no-text "Open $FIRST"
   ```

## End state

- Step 2: the 2 newest rows of the `images` table are the journey's: the newest row's `parent_id` is
  the other row's `image_id`.
- Step 3: with "Show all" unticked, the page lists no image and shows "No image is pinned". With it
  ticked, the page lists both images of the journey.
- Step 4: the lightbox of the edit shows "Edited from" and a link named for the first image. The
  link opens the first image's lightbox.
- Step 5: the lightbox shows "Forgotten" and a "Key backups" line, the call and result records of
  the first image and the list result that quotes it are forgotten, and the grid lists the edit but
  not the first image.
