# mcp-servers

Contents: [Journey](#journey), [End state](#end-state).

Settings → MCP servers lists each outside MCP server that nixie proxies, with its state, its
sign-in, its health and its tools. The user approves the server, presses Connect, signs in on the
server's own page, and the model calls the server's tools with no approval of each tool.

Run this journey on `local` only, on an `up` of its own:

- On `local`, `NIXIE_VERIFY_MCP=1 bun verify up` runs a test build of nixie with the server
  `tracker` in its config. The server is a stand-in MCP server on a loopback port, with its own
  authorization server, and it lists one tool, `lookup`. Its sign-in page approves at once.
- On `preview`, skip this journey, and list the feature as not verified there in your reply.

Approving a server takes a passkey, which a journey cannot give. Answer the server's card with the
action `approve-held-mcp`, which answers as nixie's host command does. The tools need no approval.

Before you start, run `NIXIE_VERIFY_MCP=1 bun verify up --restart` and `bun verify doctor`. Run this
journey once per `up`, because the server joins once.

## Journey

1. Record the next commands under this feature, sign the browser in, then open the page. The server
   is held, and no Connect button shows.

   ```bash
   bun verify use --feature mcp-servers
   bun verify sign-in
   bun verify browser goto /settings/mcp
   S=$(bun verify browser snapshot --until-text 'heading "MCP servers"' --until-text 'listitem "tracker"' --until-text 'Held · Waiting for your approval · Healthy' --until-text 'Review the proposal to add this server' --until-no-text 'Connect to tracker' --get snapshot)
   [[ $(grep -c 'listitem' <<<"$S") -eq 1 ]]
   ```

2. Open the server's card among the approvals, check its fields, then approve it:

   ```bash
   bun verify browser goto /proposals
   S=$(bun verify browser snapshot --until-text 'region "Always asks"' --until-text 'listitem "Connect to the MCP server tracker."' --get snapshot)
   A=${S#*'region "Always asks"'}; A=${A%%'region "'*}
   [[ $A == *'listitem "Connect to the MCP server tracker."'* ]]
   bun verify browser click --text 'Connect to the MCP server tracker.'
   S=$(bun verify browser snapshot --until-text 'clientID' --until-text 'scopes' --until-text 'read write' --until-text 'privateRange' --until-text '127.0.0.0/8' --until-text 'button "Add the server"' --get snapshot)
   grep -Eq 'definition \[ref=[a-z0-9]+\]: http://127\.0\.0\.1:[0-9]+/mcp$' <<<"$S"
   bun verify action approve-held-mcp --expect-data '{"approved":1}'
   bun verify browser goto /settings/mcp
   bun verify browser snapshot --until-text 'Added · Not signed in · Healthy' --until-text 'button "Connect to tracker"' --until-text 'No tools listed yet.'
   ```

3. Press Connect. The browser goes to the stand-in's sign-in page, which sends it back to nixie's
   return route. No card asks about the tool.

   ```bash
   bun verify browser click --role button --name 'Connect to tracker'
   URL=$(bun verify browser snapshot --until-url '/settings/mcp' --until-text 'Added · Signed in · Healthy' --until-text 'tracker.lookup' --until-text 'Available' --until-no-text 'Connect to tracker' --get url)
   [[ $URL == */settings/mcp ]]
   bun verify browser screenshot
   bun verify judge 'The list Tools of tracker holds one item, tracker.lookup Available.'
   bun verify db query "select state from mcp_tools" --expect-data '{"rows":[{"state":"exposed"}]}'
   bun verify db query "select count(*) as proposals from proposals where family = 'mcp' and cause = 'mcp_allow'" --expect-data '{"rows":[{"proposals":0}]}'
   ```

4. Script the model's next turn: it calls the tool `tracker.lookup`, and then answers.

   ```bash
   bun verify action script-reply --text 'Issue 7 is open.' --mcp-call '{"tool":"tracker.lookup","input":{"number":7}}' --expect-data '{"replies":2}'
   ```

5. Send the message, and read what the call did. The call of the read tool ran with no approval.

   ```bash
   bun verify browser goto /
   bun verify browser type --role textbox --name Message --value 'Look up issue 7.'
   bun verify browser click --role button --name Send
   bun verify conversation turn --message 'Look up issue 7.' --reply 'Issue 7 is open.'
   bun verify db query "select json_extract(payload, '$.outcome') as outcome from records where kind = 'tool_result' and thread = 'conversation' order by sequence desc limit 1" --expect-data '{"rows":[{"outcome":"result"}]}'
   bun verify proposals --tool tracker.lookup --waiting none
   ```

## End state

- Step 1: the server is held, with no Connect button, and a link to its proposal.
- Step 2: the opened card shows each fact the approval widens, and approving it adds the server with
  no sign-in.
- Step 3: the return route sends the browser back to the page, the server is signed in and healthy,
  and its one tool is available, with no card for it.
- Step 5: the model's call of the read tool ran with no approval.
