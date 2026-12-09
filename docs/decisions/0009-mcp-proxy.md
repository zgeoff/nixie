# 0009: The assistant calls external MCP tools through nixie's proxy

- Date: 2026-10-08
- Decided by: Not recorded
- Status: decided

## Decision

The assistant uses nixie's proxy for every call to an external MCP tool that nixie exposes. That
includes calls to tools from servers you run. Nixie uses the same tool policy for the assistant's
proxied and built-in calls.

## Why

- Nixie waits for [approval](0002-approvals.md) before sending a proposed action to the server.
- To apply your [rules](0004-rule-engine.md), nixie needs each tool to declare its effects.

## Rejected alternatives

| Option                                       | Why not                                                   |
| -------------------------------------------- | --------------------------------------------------------- |
| Treat tools from servers you run as built-in | Nixie cannot infer tool effects from who runs the server. |
