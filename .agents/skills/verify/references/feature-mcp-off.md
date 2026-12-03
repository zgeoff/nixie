# mcp-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `mcp` section has no MCP proxy. It offers the model no
`mcp.list_servers` tool, answers each MCP procedure with `FEATURE_OFF`, and leaves `mcp` out of the
features that `nixie.read` reports. The web client hides the MCP servers entry of its menu, and a
direct visit to `/settings/mcp` shows the page that says the feature is off in this nixie.

Run this journey on `local` only, on an `up` of its own, because the MCP servers journey needs MCP
on:

- On `local`, run `NIXIE_VERIFY_NO_MCP=1 bun verify up --restart` to start a test build of nixie
  with the `mcp` section taken out of the config. The variable applies to that one `up`, so MCP
  stays off until the next `up --restart` without it.
- On `preview`, skip this journey and list the feature as not verified there in your reply. The
  preview's config holds an `mcp` section, so MCP is on.

Before you start, run that `up` and `bun verify doctor`.

## Journey

1. Record every later command of this journey under this feature, sign the browser in, and open the
   conversation page:

   ```bash
   bun verify use --feature mcp-off
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send' --until-no-text 'link "MCP servers"'
   ```

2. Visit the MCP servers page by its address. The page shows the text that the feature is off, and
   no list of servers.

   ```bash
   bun verify browser goto /settings/mcp
   bun verify browser snapshot --until-text 'This feature is off in this nixie'
   bun verify judge 'The page shows no list of MCP servers.'
   ```

3. Check that nixie gave the model no MCP tool, and that the list holds other tools, so a count of 0
   does not mean an empty list:

   ```bash
   bun verify db query "with last as (select payload from records where kind = 'server.started' order by sequence desc limit 1) select (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value like 'mcp.%') as mcp_tools, (select count(*) from last, json_each(last.payload, '$.given.tools') t where t.value = 'task.start') as task_start_tools" --expect-data '{"rows":[{"mcp_tools":0,"task_start_tools":1}]}'
   ```

## End state

- In step 1, the menu held no MCP servers entry.
- In step 2, the MCP servers page said that the feature is off in this nixie.
- In step 3, the model's tool list held no `mcp.` tool.

Whether the journey passed or failed, run `bun verify up --restart` without `NIXIE_VERIFY_NO_MCP`,
then `bun verify doctor`, so the next journey has MCP on. To re-run this journey after a fix, start
with `NIXIE_VERIFY_NO_MCP=1 bun verify up --restart` again, because a restart without it turns MCP
on.
