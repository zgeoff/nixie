// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { hostImplementer } from '@heynixie/api';
import { match } from 'ts-pattern';
import type { McpPort } from '../start-mcp';

// The host writes the allow proposal of a tool that waits for one, as `nixie mcp allow` does after a
// proposal was declined or lapsed, and reads the notices of changes that applied with no allow, as
// `nixie mcp notices` does.
export function createHostMcpProcedures(readMcp: () => McpPort | null) {
  const mcp = hostImplementer.mcp;

  return {
    notices: mcp.notices.handler(async (options) => {
      const port = readMcp();

      if (port === null) {
        throw options.errors.MCP_NOT_STARTED();
      }

      return { notices: await port.readNotices(options.input.limit) };
    }),

    allow: mcp.allow.handler(async (options) => {
      const port = readMcp();

      if (port === null) {
        throw options.errors.MCP_NOT_STARTED();
      }

      const result = await port.allow(options.input.tool);

      return match(result)
        .with({ status: 'proposed' }, (proposed) => ({
          status: 'proposed' as const,
          tool: proposed.tool,
          proposalID: proposed.proposalID,
        }))
        .with({ status: 'unknown_tool' }, () => {
          throw options.errors.TOOL_NOT_FOUND();
        })
        .with({ status: 'nothing_to_allow' }, (nothing) => ({
          status: 'nothing_to_allow' as const,
          tool: options.input.tool,
          reason: nothing.reason,
        }))
        .exhaustive();
    }),
  };
}
