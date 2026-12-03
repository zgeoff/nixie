# devices-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `devices` section has no devices. It offers the model no device tool,
issues no code for a device session, and leaves `devices` out of the features that `nixie.read`
reports. The web client hides the Device view and Add a device entries of its menu, and a direct
visit to `/device-view` shows the page that says the feature is off in this nixie.

Run this journey on `local` only, on an `up` of its own, because every other device journey needs
devices on:

- On `local`, run `bun verify use --target local`, then
  `NIXIE_VERIFY_NO_DEVICES=1 bun verify up --restart` to start a test build of nixie with the
  `devices` section taken out of the config. The variable applies to that one `up`, so devices stay
  off until the next `up --restart` without it.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config holds a `devices` section, so its devices are on.

Before you start, run that `up` and `bun verify doctor`.

## Journey

1. Sign the browser in, and open the conversation page. The snapshot shows the Send button and, in
   the menu, no link named "Device view" or "Add a device".

   ```bash
   bun verify use --feature devices-off
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send' --until-no-text 'link "Device view"' --until-no-text 'link "Add a device"'
   ```

2. Visit the device view by its address:

   ```bash
   bun verify browser goto /device-view
   bun verify browser snapshot --until-text 'This feature is off in this nixie'
   ```

3. Check that nixie gave the model no device tool:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where (t.value like 'device.%' or t.value like 'devices.%')) as device_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools" --expect-data '{"rows":[{"device_tools":0,"task_start_tools":1}]}'
   ```

## End state

- In step 1, the menu held no device entry.
- In step 2, the device view said that the feature is off in this nixie.
- In step 3, the model's tool list held no `device.` or `devices.` tool.

Whether the journey passed or failed, run `bun verify up --restart` without
`NIXIE_VERIFY_NO_DEVICES`, then `bun verify doctor`, so the next journey has devices on. To re-run
this journey after a fix, start with `NIXIE_VERIFY_NO_DEVICES=1 bun verify up --restart` again,
because a restart without it turns devices on.
