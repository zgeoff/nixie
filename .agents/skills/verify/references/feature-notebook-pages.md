# notebook-pages

Contents: [Journey](#journey), [End state](#end-state).

On the notebook pages, read what the assistant wrote with the notebook tools. The pages never change
a note's text. `/notebook` lists the notes, newest edit first. A note's page at
`/notebook/<note ID>` shows its body, links and backlinks. A private note is absent until the user
ticks "Show private", which sets `?private=1` and writes nothing. The private note's body stays
folded until the user presses Open, which appends one `notebook.private_opened` record. A note the
assistant retired with `notebook.retire` is absent from the list until the user ticks "Show
retired", which sets `?retired=1` and writes nothing. Forget on a note's page removes the whole
note, retired or not, and so does the assistant's `notebook.forget`.

Run this journey on `local` only. The scripted model writes the notes, and the preview's real model
would write others. On `preview`, skip this journey and run no `done`. In your reply, list the
feature as not verified on `preview`.

Before you start:

- Run this journey once per `up`. It leaves both notes forgotten.
- Expect notes that earlier journeys wrote, such as memory-approval's, in the lists. The journey
  finds its own notes by their titles on the pages, and by the link between them in the database.
- Before you run the journey again, even after a failed pass, run `bun verify up --restart` and
  `bun verify doctor`. `up --restart` starts nixie on a new, empty database.

## Journey

1. Record every later command of this journey under this feature, and sign the browser in. Then
   script the model's next turn. `--notebook` queues 2 `notebook.write` calls, the second with
   `isPrivate` set, and a `notebook.link` call from the private note to the first note. `--text`
   queues the reply after them. The 4 replies are the 3 tool calls and the reply.

   ```bash
   bun verify use --feature notebook-pages
   bun verify sign-in
   bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.' --expect-data '{"replies":4}'
   ```

2. Send the message, and check that nixie stored the notes and the link. The query lists only active
   notes that are private or that a link targets: the first note with no link, then the private note
   with 1 link.

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Write down the boiler notes and a private diary entry.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Write down the boiler notes and a private diary entry.' --reply 'Both notes are in the notebook.'
   bun verify db query "select n.is_private as private, count(l.link_key) as links from notebook_notes n left join notebook_links l on l.from_note_id = n.note_id where n.state = 'active' and (n.is_private = 1 or n.note_id in (select target_id from notebook_links where target_kind = 'note')) group by n.note_id order by n.is_private" --expect-data '{"rows":[{"private":0,"links":0},{"private":1,"links":1}]}'
   bun verify db query "select count(*) as opened from records where kind = 'notebook.private_opened'" --expect-data '{"rows":[{"opened":0}]}'
   ```

3. Open the notebook with the private toggle off, and open the first note. The list shows no title
   of the private note, and the first note's page shows no link to it.

   ```bash
   bun verify browser goto /notebook
   bun verify browser snapshot --until-text 'heading "Notebook"' --until-text 'checkbox "Show private"' --until-text 'link "Boiler notes"' --until-no-text '"Show private" [checked]' --until-no-text 'Winter diary'
   bun verify judge 'The list shows no placeholder for a private note and no count of hidden notes.'
   bun verify browser click --role link --name 'Boiler notes'
   bun verify browser snapshot --until-text 'Version 1 of 1' --until-text 'The boiler trips after a cold night.' --until-text 'This note links to nothing.' --until-text 'No note links here.' --until-no-text 'Winter diary'
   ```

4. Tick "Show private", then open the private note and its body. Its "Links" region holds the link
   "Boiler notes":

   ```bash
   bun verify browser goto /notebook
   bun verify browser check --role checkbox --name 'Show private'
   bun verify browser snapshot --until-text '"Show private" [checked]' --until-text 'link "Boiler notes"' --until-text 'link "Winter diary"'
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'heading "Winter diary"' --until-text 'The assistant marked this note private. Its body is folded.' --until-text 'button "Open"' --until-no-text 'Dear diary, it snowed.'
   bun verify browser click --role button --name Open
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Dear diary, it snowed.' --until-text 'Opened' --until-text 'region "Links"' --until-text 'link "Boiler notes"' --get snapshot)
   LINKS=$(awk '/- region "Links"/ { match($0, /^ */); depth = RLENGTH; inside = 1; next } inside { match($0, /^ */); if (RLENGTH <= depth) inside = 0; else print }' <<<"$SNAPSHOT")
   [[ $LINKS == *'link "Boiler notes"'* ]]
   bun verify browser screenshot
   bun verify judge 'The body shows, a line that starts with Opened follows it, and the link Boiler notes sits under Links.'
   bun verify db query "select count(*) as opened from records where kind = 'notebook.private_opened'" --expect-data '{"rows":[{"opened":1}]}'
   ```

5. Script a turn in which the assistant retires the first note, send the message, and check the list
   with "Show retired" off and then on. The 2 replies are the retire call and the reply. The list
   and the checkbox write nothing, so the count of `notebook.` records stays the same.

   ```bash
   FIRST_ID=$(bun verify db query "select n.short_id as id from notebook_notes n where n.state = 'active' and n.note_id in (select target_id from notebook_links where target_kind = 'note')" --get 'rows[0].id')
   bun verify action script-reply --retire-note "$FIRST_ID" --text 'The boiler notes are retired.' --expect-data '{"replies":2}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Retire the boiler notes.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Retire the boiler notes.' --reply 'The boiler notes are retired.'
   bun verify db query "select retired_at is not null as retired, (select count(*) from records where kind = 'notebook.note_retired') as records from notebook_notes where short_id = '$FIRST_ID'" --expect-data '{"rows":[{"retired":1,"records":1}]}'
   BEFORE=$(bun verify db query "select count(*) as records from records where kind like 'notebook.%'" --get 'rows[0].records')
   bun verify browser goto '/notebook?private=1'
   bun verify browser snapshot --until-text 'Winter diary' --until-text '"Show private" [checked]' --until-no-text '"Show retired" [checked]' --until-no-text 'link "Boiler notes"'
   bun verify browser screenshot
   bun verify judge 'The list shows Winter diary and no link Boiler notes, with Show retired unticked.'
   bun verify browser check --role checkbox --name 'Show retired'
   bun verify browser snapshot --until-text 'link "Boiler notes"' --until-text '"Show private" [checked]' --until-text '"Show retired" [checked]' --until-url 'private=1' --until-url 'retired=1'
   bun verify browser screenshot
   bun verify judge 'The link Boiler notes carries Retired in its line.'
   AFTER=$(bun verify db query "select count(*) as records from records where kind like 'notebook.%'" --get 'rows[0].records')
   [[ $AFTER == "$BEFORE" ]]
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'link "Boiler notes"'
   ```

6. Follow the link to the retired first note, whose "Backlinks" region holds the link "Winter
   diary", and forget it with no unretire first. The local test build turns key backups off and
   stages no backup set. With backups on, the page shows "Key backups: pending" until nixie
   publishes a backup set taken at or after the forget.

   ```bash
   FIRST_ID=$(bun verify db query "select f.short_id as id from notebook_links l join notebook_notes p on p.note_id = l.from_note_id join notebook_notes f on f.note_id = l.target_id where l.target_kind = 'note' and p.is_private = 1" --get 'rows[0].id')
   bun verify browser click --role link --name 'Boiler notes'
   SNAPSHOT=$(bun verify browser snapshot --until-text 'Version 1 of 1 · Retired' --until-text 'region "Backlinks"' --until-text 'link "Winter diary"' --until-url 'private=1' --get snapshot)
   BACKLINKS=$(awk '/- region "Backlinks"/ { match($0, /^ */); depth = RLENGTH; inside = 1; next } inside { match($0, /^ */); if (RLENGTH <= depth) inside = 0; else print }' <<<"$SNAPSHOT")
   [[ $BACKLINKS == *'link "Winter diary"'* ]]
   bun verify browser click --role button --name Forget
   bun verify browser snapshot --until-text 'Forget for good' --until-text 'The model provider keeps anything nixie already sent it.'
   bun verify browser click --role button --name 'Forget for good'
   bun verify browser snapshot --until-text 'The note is forgotten.' --until-text 'Key backups: off'
   bun verify db query "select kind, json_extract(payload, '$.kind') as target, json_extract(payload, '$.by') as by, json_extract(payload, '$.removedKeys') > 0 as removed from records where kind like 'erasure.%' and json_extract(payload, '$.kind') = 'note' and json_extract(payload, '$.shortID') = '$FIRST_ID' order by sequence" --expect-data '{"rows":[{"kind":"erasure.started","target":"note","by":"user"},{"kind":"erasure.finished","target":"note","by":"user","removed":1}]}'
   ```

7. Open the notebook again, and the private note that linked to the forgotten one:

   ```bash
   bun verify browser goto '/notebook?private=1'
   bun verify browser snapshot --until-text 'link "Winter diary"' --until-no-text 'link "Boiler notes"'
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'Gone (note)'
   ```

8. Script a turn in which the assistant forgets the private note, send the message, and check that
   both notes are gone. The 2 replies are the forget call and the reply, and the log holds exactly
   one `model.reply` record after the message. The forget of the first note was checked in step 6.

   ```bash
   PRIVATE_ID=$(bun verify db query "select short_id as id from notebook_notes where state = 'active' and is_private = 1" --get 'rows[0].id')
   bun verify action script-reply --forget-note "$PRIVATE_ID" --text 'The diary note is forgotten.' --expect-data '{"replies":2}'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Forget the diary note.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Forget the diary note.' --reply 'The diary note is forgotten.' --wait-ms 60000
   bun verify browser goto '/notebook?private=1'
   bun verify db query "select count(*) as replies from records where kind = 'model.reply' and thread = 'conversation' and sequence > (select max(sequence) from records where kind = 'owner_message' and thread = 'conversation')" --expect-data '{"rows":[{"replies":1}]}'
   bun verify browser snapshot --until-text 'heading "Notebook"' --until-text 'checkbox "Show private" [checked]' --until-no-text 'Loading notes' --until-no-text "The notes can't load." --until-no-text 'link "Winter diary"' --until-no-text 'link "Boiler notes"'
   bun verify db query "select json_extract(payload, '$.by') as by, count(*) as n from records where kind = 'erasure.finished' and json_extract(payload, '$.kind') = 'note' and json_extract(payload, '$.shortID') = '$PRIVATE_ID' group by by order by by" --expect-data '{"rows":[{"by":"assistant","n":1}]}'
   ```

## End state

- Step 2: nixie holds the 2 notes, the private one with 1 link to the first, and the log holds no
  `notebook.private_opened` record.
- Step 3: with the toggle off, the list and the first note's page show no title of the private note,
  no link to it and no count.
- Step 4: the private note's page folds its body until Open. After Open, the body shows, and the log
  holds exactly 1 `notebook.private_opened` record.
- Step 5: the first note is retired, and the log holds 1 `notebook.note_retired` record. With "Show
  retired" off, the list shows no link to it. With the checkbox on, the list shows it marked
  "Retired", the address holds `retired=1`, and the log holds no new `notebook.*` record.
- Step 6: the retired first note's page shows "Retired" in its version line and lists the private
  note under Backlinks. After the forget, the page shows "The note is forgotten." and the key backup
  state, which is off on `local`. The log holds an `erasure.started` and then an `erasure.finished`
  record for the first note.
- Step 7: the list shows the private note and no link to the forgotten note. On the private note's
  page, the link to the forgotten note reads "Gone (note)".
- Step 8: the list shows neither note, and the log holds an `erasure.finished` record for the
  private note with `by` `assistant`.
