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

Follow the steps in [Check a change](../SKILL.md#check-a-change) for this journey. Read that section
for the commands `up` and `done`, and for the `data` field of each command's JSON output.

Run this journey on `local` only. The scripted model writes the notes, and the preview's real model
would write others. On `preview`, skip this journey and run no `done`. In your reply, list the
feature as not verified on `preview`.

Before you start:

- When you have not run [sign-in-enrol](feature-sign-in-enrol.md) since `up`, run it first.
- Run this journey once per `up`. It leaves both notes forgotten.
- Expect notes that earlier journeys wrote, such as memory-approval's, in the lists. Find this
  journey's notes by their titles on the pages, and by the link between them in the database.
- Before you run the journey again, even after a failed pass, run `bun verify up --restart` and
  `bun verify doctor`. Then run sign-in-enrol. `up --restart` starts nixie on a new, empty database.
- When a command exits 0 but its Expect line fails, skip `bun verify done`, and list in your reply
  the end state you expected and the `data` you got.

## Journey

1. Record every later command of this journey under this feature. Then script the model's next turn.
   `--notebook` queues 2 `notebook.write` calls, the second with `isPrivate` set, and a
   `notebook.link` call from the private note to the first note. `--text` queues the reply after
   them.

   ```bash
   bun verify use --feature notebook-pages
   bun verify action script-reply --notebook '{"title":"Boiler notes","body":"The boiler trips after a cold night.","privateTitle":"Winter diary","privateBody":"Dear diary, it snowed."}' --text 'Both notes are in the notebook.'
   ```

   Expect: `data.replies` is 4, the 3 tool calls and the reply.

2. Send the message, and check that nixie stored the notes and the link:

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Write down the boiler notes and a private diary entry.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Write down the boiler notes and a private diary entry.' --reply 'Both notes are in the notebook.'
   bun verify db query "select n.short_id as id, n.is_private as private, count(l.link_key) as links from notebook_notes n left join notebook_links l on l.from_note_id = n.note_id where n.state = 'active' and (n.is_private = 1 or n.note_id in (select target_id from notebook_links where target_kind = 'note')) group by n.note_id order by n.is_private"
   bun verify db query "select count(*) as opened from records where kind = 'notebook.private_opened'"
   ```

   Expect: `conversation turn` exits 0. The first query lists 2 rows: the first note with `private`
   0 and `links` 0, then the private note with `private` 1 and `links` 1. The private note that
   policy-proposal forgets is absent, because the query lists only active notes that are private or
   that a link targets. The second query's `opened` is 0. Note both `id` values. Put them in place
   of `<first id>` and `<private id>` in steps 5, 6 and 8, so the commands there match only this
   journey's notes.

3. Open the notebook with the private toggle off, and open the first note:

   ```bash
   bun verify browser goto /notebook
   bun verify browser snapshot --until-text 'Boiler notes'
   bun verify browser click --role link --name 'Boiler notes'
   bun verify browser snapshot --until-text 'Version 1 of 1'
   ```

   Expect: the first snapshot shows the heading "Notebook", the unticked checkbox "Show private" and
   the link "Boiler notes". It shows no text "Winter diary", no placeholder for it and no count of
   hidden notes. The second shows the body "The boiler trips after a cold night.", "This note links
   to nothing." and "No note links here.", and no text "Winter diary".

4. Tick "Show private", then open the private note and its body:

   ```bash
   bun verify browser goto /notebook
   bun verify browser check --role checkbox --name 'Show private'
   bun verify browser snapshot --until-text 'Winter diary'
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'marked this note private'
   bun verify browser click --role button --name Open
   bun verify browser snapshot --until-text 'Dear diary, it snowed.'
   bun verify browser screenshot
   bun verify db query "select count(*) as opened from records where kind = 'notebook.private_opened'"
   ```

   Expect: the first snapshot shows the ticked checkbox and both links. The second shows the heading
   "Winter diary", the line "The assistant marked this note private. Its body is folded." and a
   button "Open", and no diary body. The last shows the body, a line that starts with "Opened" and a
   link "Boiler notes" under Links. The query's `opened` is 1. The screenshot is evidence for the
   reviewer.

5. Script a turn in which the assistant retires the first note, send the message, and check the list
   with "Show retired" off and then on:

   ```bash
   bun verify action script-reply --retire-note '<first id>' --text 'The boiler notes are retired.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Retire the boiler notes.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Retire the boiler notes.' --reply 'The boiler notes are retired.'
   bun verify db query "select retired_at is not null as retired, (select count(*) from records where kind = 'notebook.note_retired') as records from notebook_notes where short_id = '<first id>'"
   bun verify db query "select count(*) as records from records where kind like 'notebook.%'"
   bun verify browser goto '/notebook?private=1'
   bun verify browser snapshot --until-text 'Winter diary'
   bun verify browser screenshot
   bun verify browser check --role checkbox --name 'Show retired'
   bun verify browser snapshot --until-text 'Boiler notes'
   bun verify browser screenshot
   bun verify db query "select count(*) as records from records where kind like 'notebook.%'"
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'Boiler notes'
   ```

   Expect: `data.replies` is 2, the retire call and the reply. `conversation turn` exits 0. The
   first query's `retired` is 1 and `records` is 1. The first snapshot shows "Winter diary", the
   ticked "Show private", the unticked "Show retired" and no link "Boiler notes". The second shows
   the link "Boiler notes" with "Retired" in its line, both checkboxes ticked, and an address that
   holds `private=1` and `retired=1`. The second and third queries give the same `records`, so the
   list and the checkbox wrote nothing. The screenshots are the evidence of the list with "Show
   retired" unticked and ticked. The last snapshot shows the private note's page, with the link
   "Boiler notes" under Links.

6. Follow the link to the retired first note, and forget it with no unretire first:

   ```bash
   bun verify browser click --role link --name 'Boiler notes'
   bun verify browser snapshot --until-text 'Retired'
   bun verify browser click --role button --name Forget
   bun verify browser snapshot --until-text 'Forget for good'
   bun verify browser click --role button --name 'Forget for good'
   bun verify browser snapshot --until-text 'Key backups: off'
   bun verify db query "select kind, json_extract(payload, '$.kind') as target, json_extract(payload, '$.by') as by, json_extract(payload, '$.removedKeys') as removed from records where kind like 'erasure.%' and json_extract(payload, '$.kind') = 'note' and json_extract(payload, '$.shortID') = '<first id>' order by sequence"
   ```

   Expect: the first snapshot shows "Version 1 of 1 · Retired" and "Winter diary" under Backlinks,
   and the page's address still holds `private=1`. The second shows the line "The model provider
   keeps anything nixie already sent it.". The last shows "The note is forgotten." and the line "Key
   backups: off", because the local test build turns backups off and stages no backup set. With
   backups on, the page shows "Key backups: pending" there until nixie publishes a backup set taken
   at or after the forget. The query lists `erasure.started` and then `erasure.finished`, both with
   `target` `note` and `by` `user`, and `removed` above 0 on the finish record.

7. Open the notebook again, and the private note that linked to the forgotten one:

   ```bash
   bun verify browser goto '/notebook?private=1'
   bun verify browser snapshot --until-text 'Winter diary'
   bun verify browser click --role link --name 'Winter diary'
   bun verify browser snapshot --until-text 'Gone (note)'
   ```

   Expect: the list shows the link "Winter diary" and no link "Boiler notes". The note's page shows
   "Gone (note)" in place of the link.

8. Script a turn in which the assistant forgets the private note, send the message, and check that
   both notes are gone:

   ```bash
   bun verify action script-reply --forget-note '<private id>' --text 'The diary note is forgotten.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Forget the diary note.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Forget the diary note.' --reply 'The diary note is forgotten.' --wait-ms 60000
   bun verify browser goto '/notebook?private=1'
   bun verify browser snapshot --until-no-text 'Loading notes'
   bun verify db query "select json_extract(payload, '$.by') as by, count(*) as n from records where kind = 'erasure.finished' and json_extract(payload, '$.kind') = 'note' and json_extract(payload, '$.shortID') in ('<first id>', '<private id>') group by by order by by"
   ```

   Expect: `data.replies` is 2, the forget call and the reply. `conversation turn` exits 0, and the
   turn replies once, because the note's session cleanup starts only after the step that forgets the
   note commits. The list shows no link "Winter diary" and no link "Boiler notes". It shows "No
   notes yet" when no earlier journey wrote a note. The last query lists `assistant` with `n` 1 and
   `user` with `n` 1.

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
- Step 8: the list shows neither note. The log holds 1 `erasure.finished` record for each of the 2
  notes, with `by` `user` for the first note and `by` `assistant` for the private one.
