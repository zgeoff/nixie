# Export the log

Export the log when you want to read the current store's event history with your own tools. The
export is a SQLite file that can contain private text, so keep it where only you can read it. For a
copy that nixie can start from, [back up the store](backup-and-restore.md).

## Write the file

1. Check that nixie is running. The export goes through your rules, and only a running nixie judges
   them.
2. Run the export with the same `NIXIE_DATA_PATH` as `nixie start`, and name a file that doesn't
   exist yet, outside `NIXIE_FILES_DIR`. The user that runs nixie will own the file, because nixie
   writes it. When nixie runs in a container, give a path inside that container:

   ```bash
   nixie export --to <export_file>
   ```

   Expect: `nixie wrote <count> events to <export_file>, with each text decrypted.` The next 2 lines
   count the texts that are missing, and why. Check the last line for the warning that only the
   file's owner can read the clear text. If the command prints `refused` instead, see
   [When it refuses](#when-it-refuses).

3. Open the file with any SQLite tool. Each event is a row of the `events` table:

   ```bash
   sqlite3 <export_file> 'select at, kind, payload from events order by seq desc limit 20'
   ```

   Expect: the last 20 events, newest first.

To see the columns in your copy, run `sqlite3 <export_file> '.schema events'`. Read
[how the server exports the log](../architecture/platform/event-log.md#exporting-the-log) for what
can change while it writes the file.

## Erase a retained item from a refused payment

Some refused payments recorded by an older release left an item and a private checkout page.
Forgetting the payment action leaves those records alone. If your store retains the send record, use
it to find the item's full ID after the action's text is gone.

Make a fresh export as above and keep it private. Open the export with
`sqlite3 -readonly <export_file>` and run this query. It lists refused actions with a surviving item
and no matching purchase. It returns no rows if the export has damaged events.

```sql
SELECT a.subject_id AS action_id, i.subject_id AS item_id, i.at
FROM events AS q
JOIN events AS a ON a.subject_id = json_extract(q.clear, '$.actionID')
JOIN events AS i ON i.subject_id = json_extract(q.payload, '$.intent.itemID')
WHERE q.kind = 'kernel.send-queued' AND q.payload_status = 'present'
  AND NOT EXISTS (SELECT 1 FROM events WHERE payload_status = 'damaged')
  AND json_type(q.payload, '$.intent.purchaseID') = 'text'
  AND json_extract(q.clear, '$.operation') = 'wallet.pay'
  AND json_extract(q.payload, '$.intent.actionID') = a.subject_id
  AND a.kind = 'kernel.action-settled' AND a.subject_type = 'kernel.action'
  AND json_extract(a.clear, '$.state') = 'refused'
  AND i.kind = 'wallet.item-kept' AND i.subject_type = 'wallet.item'
  AND i.payload_status = 'present'
  AND NOT EXISTS (
    SELECT 1 FROM events AS p WHERE p.kind = 'wallet.purchased'
      AND (json_extract(p.clear, '$.itemID') = i.subject_id
        OR json_extract(p.clear, '$.actionID') = a.subject_id
        OR p.subject_id = json_extract(q.payload, '$.intent.purchaseID'))
  );
```

Match the full action ID from your payment to exactly one row. Never choose by item name, time or
row order. If you can't verify the ID, a field is missing or the records disagree, leave the item
alone. For a recorded purchase, use the purchase's own Forget control.

To erase that item and its private page from the live store, use your
[signed-in client](../../libs/contract/README.md#usage). Restoring an older backup can bring both
back, so [delete the older copies](backup-and-restore.md#after-a-forget) too. Set `itemID` to that
row's full `item_id`.

```ts
const result = await nixie.act(
  'kernel.forget',
  { subject: { type: 'wallet.item', id: itemID } },
  { clientActionID: crypto.randomUUID() },
);
```

Check that `result.kind` is `done`. Make a fresh export. In both exports, replace `<item_id>` below
with the verified item ID. A `made-with` reference links each private page to its item. Compare the
same event IDs and check that the item and each linked page changed from `present` to `erased`.

```sql
SELECT e.event_id, e.kind, e.payload_status FROM events AS e
WHERE (e.kind = 'wallet.item-kept' AND e.subject_id = '<item_id>')
   OR (e.kind = 'files.saved' AND json_extract(e.clear, '$.feature') = 'wallet'
       AND json_extract(e.clear, '$.isListed') = 0
       AND EXISTS (
         SELECT 1 FROM json_each(e."references") AS r
         WHERE json_extract(r.value, '$.role') = 'made-with'
           AND json_extract(r.value, '$.target.type') = 'wallet.item'
           AND json_extract(r.value, '$.target.id') = '<item_id>'
       ));
```

The first export still holds the text. Remove both exports when you finish.

## When it refuses

A refusal reads `refused <reason>:` and the cause. These need more from you:

- `asked`: one of your rules asks before an export. Approve it in the web app, and nixie writes the
  file then.
- `denied`: one of your rules denies the export. Change that rule on the rules page, then export
  again. When the rule is added while an export runs, the finished file stays until nixie stops, and
  nixie then deletes it. Delete it yourself if you don't want to wait.
- `path-exists` for a name that ends in `.partial`: an export that was killed can leave this file,
  which holds part of your log in clear text. Check that no export is running, delete the file, and
  export again.
- `unfinished`: the export takes longer than the command waits. nixie goes on with it, and
  `<export_file>` appears once it is whole.

## What the file leaves out

- Each secret you gave nixie, such as a token. Its row has `withheld` as its `payload_status`.
- The contents of your files, and the keys that open them. The log records each file's name and
  size.
- The payload of each event nixie erased before the export. Its row has `erased` as its
  `payload_status`. Check `erased_at` for the time and `erased_by` for the reason (`forget`,
  `expiry` or `dropped`). For events imported after erasure, either field or both can be null.

When an old message quotes a secret, the export takes the secret out of the message, except for a
value shorter than 8 characters or a secret you have since removed. If you ever typed such a secret
in a message, forgetting that message removes only the message. A transcript, a saved request or an
earlier result may still contain the secret. Check the entire export before sharing it. Keep the
file private if you can't rule out a remaining copy.

## After a forget

An export can keep what you forget while nixie writes it. Forgetting something later leaves the
export unchanged. Delete the file and all copies when you no longer need them.

When you [forget an item](../decisions/0072-forget-is-narrow.md), other records can still hold its
words. Check transcripts, saved results and earlier exports before you share a file.

Retained imported events have `origin = 'imported'`. Their sequence numbers can have gaps. Erased
events still have a row. When you check for earlier copies of your words, include any exports and
backups from the release that recorded or imported them.
