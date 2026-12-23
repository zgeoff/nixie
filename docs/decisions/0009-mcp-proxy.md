# 0009: Each connected MCP server is a feature, and its tools are nixie's actions

- Date: 2026-10-08
- Updated: 2026-12-20
- Decided by: the user
- Status: decided
- Not built yet: [MCP servers](../design/features/mcp.md)

## Decision

Each MCP server you connect is a feature of its own, which the MCP feature brings while nixie runs.
Each of its tools is an action beside nixie's own, under its own name, such as `garden.dig`. nixie
uses the same policy for those actions as for its own, and asks your [rules](0004-rule-engine.md)
before it sends one to the server.

## Why

- Your [rules](0004-rule-engine.md), a task's limits and the activity name a server's tool as they
  name any other action, so MCP needs no rules or records of its own.
- Connecting a server means you trust it. nixie believes what the server says about each tool, and
  counts what it leaves out as the protocol's defaults. Each tool's effect is its own name, so a
  rule written against the tool's name covers it.

## Rejected alternatives

| Option                                                    | Why not                                                                                                           |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| One `mcp.run` action that takes a server and a tool name  | A rule, a limit or a record would see only `mcp.run`, so a server's tools would be second to nixie's own actions. |
| Treat tools from servers you run as nixie's built-in code | A server you run still decides what its tools do, so nixie holds every server's tools to the same rules.          |
