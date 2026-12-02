# mail-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `mail` section has no mailbox. It offers the model no `mail.` tool,
wakes nothing on a mail to the assistant's address, and leaves `mail` out of the features that
`nixie.read` reports. The web client has no entry or page that the mail flag alone changes. A
journey cannot read the feature list, so the mail-off e2e suite checks it, and this journey checks
the model's tool list, which differs with the flag.

Run this journey on `local` only. A plain `bun verify up` leaves the `mail` section out of the
config, because only a start with `NIXIE_VERIFY_MAIL=1` adds it:

- On `local`, run `bun verify up --restart` without `NIXIE_VERIFY_MAIL`. When an earlier journey
  started nixie with that variable, this `up` turns mail off again.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config has no `mail` section either, so the preview has no mailbox to check.

Before you start, run that `up` and `bun verify doctor`.

## Journey

1. Record every later command of this journey under this feature, sign the browser in, and open the
   tasks page to check that the web client loads against this nixie:

   ```bash
   bun verify use --feature mail-off
   bun verify sign-in
   bun verify browser goto /tasks
   bun verify browser snapshot --until-text 'heading "Tasks"'
   ```

2. Check that nixie gave the model no mail tool, and that the list holds other tools, so a count of
   0 does not mean an empty list:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'mail.%') as mail_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools" --expect-data '{"rows":[{"mail_tools":0,"task_start_tools":1}]}'
   ```

## End state

- In step 1, the tasks page loaded.
- In step 2, the model's tool list held no `mail.` tool.
