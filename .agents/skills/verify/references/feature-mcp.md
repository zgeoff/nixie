# mcp

nixie proxies outside MCP servers. The user adds a server in the deployment config, approves it on
the approvals page with a passkey, and signs in to it on the MCP servers page. nixie then lists the
server's tools, and the model calls them like its own.

## Sub-features

- held-server: a server that the config adds waits on the approvals page under "Always asks", as
  "Connect to the MCP server <name>.". Its card shows the URL, the client ID, the scopes and the
  private range, "Asked because: your config adds an MCP server or widens what one may do.", and the
  buttons "Add the server", "Defer" and "Decline".
- servers-page: `/settings/mcp` lists each server with its address, its state, such as "Held ·
  Waiting for your approval · Healthy" or "Added · Not signed in · Healthy", and a link "Review the
  proposal to add this server" while it waits.
- sign-in: once added, the entry has a "Connect to <name>" button. After the sign-in, the state
  reads "Signed in", and the list "Tools of <name>" shows each tool as "Available".
- call: the model calls a tool as `<server>.<tool>`, such as `tracker.lookup`, and the turn reads
  its result.

## How a user reaches it

- Add a server to the deployment config's `mcp` section, then open "Proposals" and press "Add the
  server".
- Open "MCP servers" in the main navigation, and press "Connect".

## How to drive it

Start the run with `NIXIE_VERIFY_MCP=1`. It adds the server `tracker` to the config: a stand-in on a
loopback address with one tool, `lookup`. Read the page and the card:

```wringer
bun verify browser goto /settings/mcp
bun verify browser goto /proposals
bun verify browser click --text 'Connect to the MCP server tracker.'
```

"Add the server" takes a passkey, so approve it as the user would with the action, then sign in on
the page and read the tools:

```wringer
bun verify action approve-held-mcp
bun verify browser goto /settings/mcp
bun verify browser click --role button --name 'Connect to tracker'
bun verify db query "select state from mcp_tools"
```

Queue a reply that calls the tool, send a message as the `chat` map says, and read the call's
result:

```wringer
bun verify action script-reply --text 'Issue 7 is open.' --mcp-call '{"tool":"tracker.lookup","input":{"number":7}}'
bun verify db query "select payload from records where kind = 'tool_result' order by sequence desc limit 1"
```

## Gotchas

- Say in `--not-reached` of `done` that you approved the server with `action approve-held-mcp`, not
  the passkey button.
- The sign-in finishes in the background: reload `/settings/mcp` before you judge the tools list.
- Until you approve it, the card waits on the approvals page of every check in the run, under
  "Always asks".
