# mail-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `mail` section has no mailbox. It offers the model no `mail.` tool,
wakes nothing on a mail to the assistant's address, and leaves `mail` out of the features that
`nixie.read` reports. The web client has no entry or page that the mail flag alone changes. A
journey cannot read the feature list, so the mail-off e2e suite checks it, and this journey checks
the model's tool list, which differs with the flag.

Run this journey on `local` only. A plain `bun verify up` leaves the `mail` section out of the
config, because only a start with `NIXIE_VERIFY_MAIL=1` adds it:

- On `local`, run `bun verify use --target local`, then `bun verify up --restart` without
  `NIXIE_VERIFY_MAIL`. When an earlier journey started nixie with that variable, this `up` turns
  mail off again.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config has no `mail` section either, so the preview has no mailbox to check.

Before you start, run that `up` and `bun verify doctor`, then do
[sign-in-enrol](feature-sign-in-enrol.md), because the journey needs a signed-in user.

## Journey

1. Record every later command of this journey under this feature, and open the tasks page to check
   that the web client loads against this nixie:

   ```bash
   bun verify use --feature mail-off
   bun verify browser goto /tasks
   bun verify browser snapshot --until-text 'Tasks'
   ```

   Expect: all three commands exit 0. The snapshot shows the Tasks page.

2. Check that nixie gave the model no mail tool:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'mail.%') as mail_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools"
   ```

   Expect: one row, with `mail_tools` 0 and `task_start_tools` 1.

## End state

- In step 1, the tasks page loaded.
- In step 2, the model's tool list held no `mail.` tool.

Once the end state matches, run `bun verify done`. When a command fails, follow its row in
[Exit codes](exit-codes.md), and skip `done`. When every command exits 0 but the end state differs,
such as a tool list that holds a `mail.` tool, skip `done` and follow step 5 of Check a change in
[SKILL.md](../SKILL.md). Fix the app's code when your change broke the feature. Otherwise list the
feature in your reply with the end state you expected and the `data` you got. When `done` itself
fails, follow its row in Exit codes and run the journey again.
