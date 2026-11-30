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

- On `local`, run `bun verify use --target local`, then `bun verify up --restart` without
  `NIXIE_VERIFY_CODING`. When an earlier journey started nixie with that variable, this `up` turns
  coding off again.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config has no `coding` section either, so the preview has no coding runner to check.

Before you start, run that `up` and `bun verify doctor`, then do
[sign-in-enrol](feature-sign-in-enrol.md), because the journey needs a signed-in user.

## Journey

1. Record every later command of this journey under this feature, and open the tasks page to check
   that the web client loads against this nixie:

   ```bash
   bun verify use --feature coding-off
   bun verify browser goto /tasks
   bun verify browser snapshot --until-text 'Tasks'
   ```

   Expect: all three commands exit 0. The snapshot shows the Tasks page.

2. Check that nixie gave the model no coding tool:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'coding.%') as coding_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools"
   ```

   Expect: one row, with `coding_tools` 0 and `task_start_tools` 1.

## End state

- In step 1, the tasks page loaded.
- In step 2, the model's tool list held no `coding.` tool.

Once the end state matches, run `bun verify done`. When a command fails, follow its row in
[Exit codes](exit-codes.md), and skip `done`. When every command exits 0 but the end state differs,
such as a tool list that holds a `coding.` tool, skip `done` and follow step 5 of Check a change in
[SKILL.md](../SKILL.md). Fix the app's code when your change broke the feature. Otherwise list the
feature in your reply with the end state you expected and the `data` you got. When `done` itself
fails, follow its row in Exit codes and run the journey again.
