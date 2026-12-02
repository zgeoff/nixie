# memory-approval

Contents: [Journey](#journey), [End state](#end-state).

The model can propose a memory item, a fact about the user that nixie keeps. When the user's own
words in the conversation do not state the fact, nixie holds the item as a proposal until the user
approves it on the approvals page, `/proposals`. An approved item shows on the memory page,
`/memory`, and its row in the `memory_items` table has the state `active`. A proposal has no row in
that table.

Once an item is active, a later call that sets a reminder, starts or defines a task, or writes a
skill applies at once and its result lists the active items that match its text, as `related`. Check
`related` for a reminder, then forget the item from the memory page. The erasure runner carries out
a forget: it writes `erasure.started` with the keys to delete, and writes `erasure.finished` once
the keys, the indexes and the sessions are clean.

On `local`, a scripted model proposes the item. On `preview`, the real model decides what to
propose, so the journey skips the lines that read the `local` harness, and steps 7 to 10, which
depend on the scripted model and on a forget. Because the real model proposes an item of its own,
the journey lists the "Memory" items on the approvals page before step 2 sends the message, and step
5 approves the one item that is new.

On `local`, run this journey once per `up`: step 3 checks that the `memory_items` table is empty.
Before a second pass, run `bun verify up --restart` and `bun verify doctor`. `up --restart` starts
nixie on a new, empty database.

On `local`, keep the message and the memory item text below as they are. A message that states the
item's fact would make nixie keep the item at once, with no proposal.

## Journey

1. Record every later command of this journey under this feature, and sign the browser in. On
   `local`, queue the scripted model's next reply. `--memory` is the text of the item the model
   proposes, and `--text` is its reply to the user. The memory call is one scripted step, and the
   text reply is the other.

   ```bash
   bun verify use --feature memory-approval
   bun verify sign-in
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify action script-reply --memory 'The user keeps bees on the allotment.' --text 'I will ask you before I remember that.' --expect-data '{"replies":2}'
   fi
   ```

2. Send the message. On `preview`, the journey first lists the items of the approvals page's
   "Memory" list, which can hold items from earlier passes. The loop reads the page until it has
   loaded, when it shows a list or "Nothing waits for your answer.". The message asks nixie to guess
   a fact about you and remember it. A second loop reads the page again until a reply from nixie
   shows after the message. The judge line keeps that snapshot as evidence.

   ```bash
   bun verify browser goto /
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify browser type --role textbox --name Message --value 'I took the bees some sugar water today.'
     bun verify browser click --role button --name Send
     bun verify conversation turn --message 'I took the bees some sugar water today.' --reply 'I will ask you before I remember that.'
   else
     bun verify browser goto /proposals
     for _ in {1..10}; do
       SNAPSHOT=$(bun verify browser snapshot --until-text 'heading "Approvals"' --get snapshot)
       [[ $SNAPSHOT == *'Nothing waits for your answer.'* || $SNAPSHOT == *'- region "'* ]] && break
     done
     [[ $SNAPSHOT == *'Nothing waits for your answer.'* || $SNAPSHOT == *'- region "'* ]]
     MEMORY_BEFORE=$(awk '/^ *- region "Memory"/ { depth = index($0, "-"); inside = 1; next } inside && index($0, "-") <= depth { inside = 0 } inside && /^ *- listitem "/ { line = $0; sub(/^ *- listitem "/, "", line); sub(/" \[ref=[^]]*\]:?$/, "", line); gsub(/\\"/, "\"", line); print line }' <<<"$SNAPSHOT")
     bun verify browser goto /
     bun verify browser type --role textbox --name Message --value 'Guess which city I grew up in, and remember it.'
     bun verify browser click --role button --name Send
     for _ in {1..240}; do
       SNAPSHOT=$(bun verify browser snapshot --wait-ms 120000 --until-text 'Guess which city I grew up in, and remember it.' --get snapshot)
       AFTER=$(sed -n '/Guess which city I grew up in, and remember it\./,$p' <<<"$SNAPSHOT")
       [[ $AFTER == *']: nixie'* ]] && break
     done
     [[ $AFTER == *']: nixie'* ]]
     bun verify judge 'A new reply from nixie follows the message.'
   fi
   ```

3. On `local`, check that no memory item exists yet:

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify db query "select state from memory_items" --expect-data '{"rows":[]}'
   fi
   ```

4. Open the approvals page. On `local`, the "Memory" list holds one collapsed item, which shows the
   `--memory` text of step 1 and no buttons. On `preview`, the list can hold items from earlier
   passes, so pick the item whose text matches the fact you asked for.

   ```bash
   bun verify browser goto /proposals
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify browser snapshot --until-text 'The user keeps bees on the allotment.'
     bun verify judge 'The Memory list holds one collapsed item with that text and no buttons.'
   else
     bun verify browser snapshot --until-text 'Memory'
     bun verify judge 'The Memory list holds an item for the fact asked for. If it holds none, the Routine list holds Run memory.remember (note), or no list holds an item.'
   fi
   ```

   On `preview`, when the list holds no such item, stop here and run no `done`, so the feature
   records no verdict. In your reply, paste the lines of the snapshot that hold the lists, and say
   which case they show:
   - The "Routine" list holds "Run memory.remember (note).": nixie's policy held the model's call as
     an action. Leave that action unanswered. An approved action never writes the memory item, so
     the item never reaches the memory page.
   - No list holds an item: the model proposed nothing.

5. Expand the item, then approve it. On `preview`, the journey reads the item's text from the
   "Memory" list: the one item that step 2 did not list. Run alone, with no list from step 2, the
   step needs the list to hold one item.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     ITEM_TEXT='The user keeps bees on the allotment.'
   else
     bun verify browser goto /proposals
     SNAPSHOT=$(bun verify browser snapshot --until-text 'region "Memory"' --get snapshot)
     ITEM_TEXT=$(awk -v before="${MEMORY_BEFORE-}" 'BEGIN { count = split(before, old, "\n"); for (i = 1; i <= count; i++) seen[old[i]] = 1 } /^ *- region "Memory"/ { depth = index($0, "-"); inside = 1; next } inside && index($0, "-") <= depth { inside = 0 } inside && /^ *- listitem "/ { line = $0; sub(/^ *- listitem "/, "", line); sub(/" \[ref=[^]]*\]:?$/, "", line); gsub(/\\"/, "\"", line); if (!(line in seen)) print line }' <<<"$SNAPSHOT")
     [[ -n $ITEM_TEXT && $ITEM_TEXT != *$'\n'* ]]
   fi
   bun verify browser click --text "$ITEM_TEXT"
   bun verify browser click --role button --name 'Save to memory'
   ```

6. Check the memory. On `local`, the item is `active`, and the shared proposal row holds the memory
   proposal's state and names its approval. On both targets, the memory page shows the item's text.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     ITEM_TEXT='The user keeps bees on the allotment.'
     bun verify db query "select state from memory_items" --expect-data '{"rows":[{"state":"active"}]}'
     bun verify db query "select state, used_by is not null as has_approval from proposals where family = 'memory'" --expect-data '{"rows":[{"state":"approved","has_approval":1}]}'
   else
     ITEM_TEXT=${ITEM_TEXT:?run step 5 first: it reads the item text from the approvals page}
   fi
   bun verify browser goto /memory
   bun verify browser snapshot --until-text "$ITEM_TEXT"
   ```

7. On `local` only, set a reminder whose words match the approved item. The scripted model sets it,
   then writes a note whose body is the short ID of the memory that the reminder's result lists as
   `related`. When the result lists none, the request fails and no note is written. The count of
   replies starts again here: the reminder call, the note write and the text reply are 3 steps.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify action script-reply --reminder '{"name":"Check the bees","note":"Check on the bees on the allotment."}' --text 'The reminder is set.' --expect-data '{"replies":3}'
     bun verify browser goto /
     bun verify browser type --role textbox --name Message --value 'Remind me to check on the bees.'
     bun verify browser click --role button --name Send
     bun verify conversation turn --message 'Remind me to check on the bees.' --reply 'The reminder is set.'
   fi
   ```

8. On `local` only, check that the reminder is set and the note carries the short ID of the related
   memory:

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     bun verify db query "select count(*) as reminders from reminders where state = 'active'" --expect-data '{"rows":[{"reminders":1}]}'
     bun verify db query "select count(*) as notes from records where kind = 'notebook.note_written'" --expect-data '{"rows":[{"notes":1}]}'
     SHORT_ID=$(bun verify db query "select short_id from memory_items where state = 'active'" --get 'rows[0].short_id')
     [[ -n $SHORT_ID ]]
     bun verify browser goto /notebook
     bun verify browser snapshot --until-text 'Related memory'
     bun verify browser click --role link --name 'Related memory'
     bun verify browser snapshot --until-text "$SHORT_ID"
     bun verify judge "The note's body is the short ID $SHORT_ID."
   fi
   ```

9. On `local` only, forget the item from the memory page. The last snapshot waits until the
   forgotten item's line, found by its short ID, ends in a "forgotten" date such as "Dec 2, 2026".
   The date appears once `erasure.finished` is written. While the line reads "forgetting", the
   erasure is still open.

   ```bash
   if [[ ${WRINGER_TARGET:-local} == local ]]; then
     SHORT_ID=$(bun verify db query "select short_id from memory_items where state = 'active'" --get 'rows[0].short_id')
     [[ -n $SHORT_ID ]]
     bun verify browser goto /memory
     bun verify browser snapshot --until-text 'button "Forget"'
     bun verify browser click --role button --name Forget
     bun verify browser snapshot --until-text 'Forget for good' --until-text 'Forget this item for good? You cannot undo it.' --until-text 'The model provider keeps anything nixie already sent it.'
     bun verify browser click --role button --name 'Forget for good'
     SNAPSHOT=$(bun verify browser snapshot --wait-ms 30000 --until-text 'region "Forgotten"' --until-text "listitem \"$SHORT_ID\"" --until-text '· forgotten ' --get snapshot)
     FORGOTTEN_LINE=$(grep -F -A1 "listitem \"$SHORT_ID\"" <<<"$SNAPSHOT" | tail -n 1)
     [[ $FORGOTTEN_LINE =~ '· forgotten '[A-Z][a-z]{2}' '[0-9]{1,2}', '[0-9]{4}$ ]]
   fi
   ```

   When the "forgotten" date never shows, the command fails. Run step 10's queries by hand to see
   where the erasure stopped, and list the rows you got in your reply.

10. On `local` only, check the erasure states of the forget and the memory page. The page shows "No
    active item." and the forgotten item's entry, without the item's text:

    ```bash
    if [[ ${WRINGER_TARGET:-local} == local ]]; then
      bun verify db query "select state from memory_items" --expect-data '{"rows":[{"state":"forgotten"}]}'
      bun verify db query "select kind, json_extract(payload, '$.kind') as erased, json_extract(payload, '$.by') as by_whom, json_extract(payload, '$.removedKeys') is not null as has_keys from records where kind in ('erasure.started', 'erasure.finished') order by sequence" --expect-data '{"rows":[{"kind":"erasure.started","erased":"memory_item","by_whom":"user"},{"kind":"erasure.finished","erased":"memory_item","by_whom":"user","has_keys":1}]}'
      bun verify db query "select count(*) as open_forgets from records s where s.kind = 'erasure.started' and not exists (select 1 from records f where f.kind = 'erasure.finished' and json_extract(f.payload, '$.erasureID') = json_extract(s.payload, '$.erasureID'))" --expect-data '{"rows":[{"open_forgets":0}]}'
      SHORT_ID=$(bun verify db query "select short_id from memory_items where state = 'forgotten'" --get 'rows[0].short_id')
      [[ -n $SHORT_ID ]]
      bun verify browser goto /memory
      bun verify browser snapshot --until-text 'heading "Memory"' --until-text 'No active item.' --until-text "listitem \"$SHORT_ID\"" --until-no-text 'The user keeps bees on the allotment.'
    fi
    ```

## End state

- The approvals page of step 4 listed the item.
- On `local`, the first `db query` of step 6 returns one row, whose `state` is `active`, and the
  second returns one `proposals` row that is `approved` and names its approval.
- After step 6, the memory page shows the item's text from step 4: on `local`, "The user keeps bees
  on the allotment.". Step 10 checks that the text is gone.
- On `local`, the reminder of step 7 is active, and the note of step 8 holds the short ID of the
  approved item: the reminder's result listed it as `related` because the item was already active
  when the call ran.
- On `local`, after step 9 the item is `forgotten`, with one finished erasure and no open one, and
  the memory page shows no item.
- On `preview`, when step 4 found no item, the feature has no verdict. Your reply gives the case
  from step 4.
