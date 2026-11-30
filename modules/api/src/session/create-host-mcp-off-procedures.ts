// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { hostImplementer } from '../host/host-implementer';

// The answers of the host's MCP procedures while the mcp feature is off: the config sets no mcp
// section.
export function createHostMcpOffProcedures() {
  const mcp = hostImplementer.mcp;

  return {
    notices: mcp.notices.handler((options) => {
      throw options.errors.MCP_NOT_CONFIGURED();
    }),

    allow: mcp.allow.handler((options) => {
      throw options.errors.MCP_NOT_CONFIGURED();
    }),
  };
}
