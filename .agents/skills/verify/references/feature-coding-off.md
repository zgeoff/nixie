# coding-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `coding` section has no coding runner. It offers the model no `coding.`
tool, and leaves `coding` out of the features that `nixie.read` reports. The web client has no entry
or page that the coding flag alone changes: it shows the "Coding sessions" group only when a
supervised coding task exists, and a nixie with no coding runner has none. A journey cannot read the
feature list, so the coding-off e2e suite checks it, and this journey checks the model's tool list,
which differs with the flag.

Run this journey on `local` only. A plain `bun verify up` leaves the `coding` section out of the
config, because only a start with `NIXIE_VERIFY_CODING=1` adds it:

- On `local`, run `bun verify up --restart` without `NIXIE_VERIFY_CODING`. When an earlier journey
  started nixie with that variable, this `up` turns coding off again.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config has no `coding` section either, so the preview has no coding runner to check.

Before you start, run that `up` and `bun verify doctor`.

## Journey

1. Sign the browser in, and open the tasks page to check that the web client loads against this
   nixie:

   ```bash
   bun verify use --feature coding-off
   bun verify sign-in
   bun verify browser goto /tasks
   bun verify browser snapshot --until-text 'heading "Tasks"'
   ```

2. Check that nixie gave the model no coding tool, and still gave it `task.start`:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'coding.%') as coding_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools" --expect-data '{"rows":[{"coding_tools":0,"task_start_tools":1}]}'
   ```

## End state

- In step 1, the tasks page loaded.
- In step 2, the model's tool list held no `coding.` tool.
