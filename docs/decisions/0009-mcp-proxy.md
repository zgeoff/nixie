# 0009: nixie proxies every external MCP server

- Date: 2026-10-08
- Decided by: Unrecorded
- Status: decided

## Decision

The model calls tools from external MCP servers only through nixie's proxy. This includes servers
you run yourself. nixie applies the same rules to calls through the proxy as to calls to its own
tools.

## Why

- nixie needs to enforce its [approval rules](0002-approvals.md) before a call reaches the server.
- nixie needs each tool's declared effects to apply your [rules](0004-rule-engine.md).

## Rejected alternatives

| Option                                  | Why not                                                            |
| --------------------------------------- | ------------------------------------------------------------------ |
| Treat servers you run as built-in tools | When you run a server, nixie still can't see what the server does. |
