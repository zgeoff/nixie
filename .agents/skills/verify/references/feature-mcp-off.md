# mcp-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `mcp` section has no MCP proxy. It offers the model no
`mcp.list_servers` tool, answers each MCP procedure with `FEATURE_OFF`, and leaves `mcp` out of the
features that `nixie.read` reports. The web client hides the MCP servers entry of its menu, and a
direct visit to `/settings/mcp` shows the page that says the feature is off in this nixie.

Run this journey on `local` only, on an `up` of its own, because the MCP servers journey needs MCP
on:

- On `local`, run `bun verify use --target local`, then
  `NIXIE_VERIFY_NO_MCP=1 bun verify up --restart` to start a test build of nixie with the `mcp`
  section taken out of the config. The variable applies to that one `up`, so MCP stays off until the
  next `up --restart` without it.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config holds an `mcp` section, so MCP is on.

Before you start, run that `up` and `bun verify doctor`, then do
[sign-in-enrol](feature-sign-in-enrol.md), because the journey needs a signed-in user.

## Journey

1. Record every later command of this journey under this feature, and open the conversation page:

   ```bash
   bun verify use --feature mcp-off
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send'
   ```

   Expect: all three commands exit 0. The snapshot shows the Send button and, in the menu, no link
   named "MCP servers".

2. Visit the MCP servers page by its address:

   ```bash
   bun verify browser goto /settings/mcp
   bun verify browser snapshot --until-text 'This feature is off in this nixie'
   ```

   Expect: both commands exit 0. The snapshot shows the text that the feature is off, and no list of
   servers.

3. Check that nixie gave the model no MCP tool:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'mcp.%') as mcp_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools"
   ```

   Expect: one row, with `mcp_tools` 0 and `task_start_tools` 1.

## End state

- In step 1, the menu held no MCP servers entry.
- In step 2, the MCP servers page said that the feature is off in this nixie.
- In step 3, the model's tool list held no `mcp.` tool.

Once the end state matches, run `bun verify done`. When a command fails, follow its row in
[Exit codes](exit-codes.md), and skip `done`. When every command exits 0 but the end state differs,
such as a menu that still shows the MCP servers entry or a tool list that holds an `mcp.` tool, skip
`done` and follow step 5 of Check a change in [SKILL.md](../SKILL.md). Fix the app's code when your
change broke the feature. Otherwise list the feature in your reply with the end state you expected
and the `data` you got. When `done` itself fails, follow its row in Exit codes and run the journey
again.

Whether the journey passed or failed, run `bun verify up --restart` without `NIXIE_VERIFY_NO_MCP`,
then `bun verify doctor`, so the next journey has MCP on. When either fails, follow its row in Exit
codes, and run both again before any other journey. To re-run this journey after a fix, start with
`NIXIE_VERIFY_NO_MCP=1 bun verify up --restart` again, because a restart without it turns MCP on.
