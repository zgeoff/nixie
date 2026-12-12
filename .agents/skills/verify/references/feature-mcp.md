# mcp

nixie proxies outside MCP servers. The user adds a server in the deployment config, and nixie
applies it at start. The user signs in to it on the MCP servers page. nixie then lists the server's
tools, and the model calls them like its own.

## Sub-features

- servers-page: `/settings/mcp` lists each server with its address, its state and its health. A
  server that the config adds shows as added, with no card on the approvals page.
- sign-in: once added, the entry has a "Connect to <name>" button. After the sign-in, the state says
  so, and the list "Tools of <name>" shows each tool.
- call: the model calls a tool as `<server>.<tool>`, such as `tracker.lookup`, and the turn reads
  its result.

## How a user reaches it

- Add a server to the deployment config's `mcp` section and restart nixie.
- Open "MCP servers" in the main navigation, and press "Connect".

## How to drive it

Start the run with `NIXIE_VERIFY_MCP=1`. It adds the server `tracker` to the config: a stand-in on a
loopback address with one tool, `lookup`. Read the page, which shows the server as added with no
card on the approvals page, then sign in and read the tools:

```wringer
bun verify browser goto /settings/mcp
bun verify browser goto /proposals
bun verify browser goto /settings/mcp
bun verify browser click --role button --name 'Connect to tracker'
bun verify db query "select state from mcp_tools"
```

Queue a reply that calls the tool, send a message as the [chat map](feature-chat.md) says, and read
the call in the turn's records and the tool's output in the model's input. The `tool_result` record
holds the call's outcome and sources, never the output:

```wringer
bun verify action script-reply --text 'Issue 7 is open.' --mcp-call '{"tool":"tracker.lookup","input":{"number":7}}'
bun verify conversation turn
bun verify model input
```

## Gotchas

- The sign-in finishes in the background: reload `/settings/mcp` before you judge the tools list.
