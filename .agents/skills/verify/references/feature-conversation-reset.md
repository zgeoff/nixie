# conversation-reset

Contents: [Journey](#journey), [End state](#end-state).

A reset of the conversation forgets every message on the conversation thread. It runs through the
erasure runner: nixie writes `erasure.started`, deletes the keys of the thread's records, then
writes `erasure.finished` and the `log_reset` record in one transaction. The server restarts, and
the next turn starts with no history. The memory items, the other threads and the signed-in browsers
stay.

Run this journey on `local` only, and after every other journey, because the reset restarts the
server. On `preview`, skip this journey and run no `done`. In your reply, list the feature as not
verified on `preview`.

Run this journey once per `up`. Before you run it again, even after a failed pass, run
`bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, send a message, and count the records the reset will forget:

   ```bash
   bun verify use --feature conversation-reset
   bun verify sign-in
   bun verify action script-reply --text 'The ferry leaves at six.'
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'When does the ferry leave?'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'When does the ferry leave?' --reply 'The ferry leaves at six.'
   READABLE=$(bun verify db query "select count(*) as readable from records where thread = 'conversation' and key_id is not null" --get 'rows[0].readable')
   [[ $READABLE -ge 2 ]]
   ```

2. Reset the conversation from the host. The host command prints the count of keys removed, 1 or
   more, and a "Key backups" line:

   ```bash
   PRINTED=$(bun verify action reset-conversations-from-host --get printed)
   [[ $PRINTED =~ ^nixie\ removed\ [1-9][0-9]*\ keys\ of\ the\ conversation\ up\ to\ sequence\ [0-9]+ ]]
   grep -q '^Key backups' <<<"$PRINTED"
   ```

3. Wait for the server to start again, then check what the log holds and what the page shows. The
   log lists `erasure.started`, `erasure.finished` and then `log_reset`, and `erasure.finished`
   removed 1 or more keys. A record keeps its `key_id` after the reset: the key is gone from the key
   store. The page counts as loaded once the list "Conversation", which renders only after the
   history loads, holds the note "reset".

   ```bash
   bun verify browser goto /
   bun verify browser snapshot --until-text 'list "Conversation"' --until-text 'note "reset"' --until-text 'button "Send"' --until-no-text 'Loading the conversation' --until-no-text 'When does the ferry leave?' --until-no-text 'The ferry leaves at six.'
   bun verify db query "select kind, case when kind = 'erasure.finished' then json_extract(payload, '$.removedKeys') >= 1 else 1 end as ok from records where kind in ('erasure.started', 'erasure.finished', 'log_reset') and (kind = 'log_reset' or json_extract(payload, '$.kind') = 'conversation') order by sequence" --expect-data '{"rows":[{"kind":"erasure.started","ok":1},{"kind":"erasure.finished","ok":1},{"kind":"log_reset","ok":1}]}'
   ```

## End state

- Step 1: the conversation thread holds at least 2 records that still have a key.
- Step 2: the host command exits 0 and prints the count of keys removed and a "Key backups" line.
- Step 3: the log holds one finished erasure of the conversation, followed by `log_reset`, and the
  page shows the reset note and neither message.
