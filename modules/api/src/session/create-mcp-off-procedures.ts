import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { refuseFeature } from '../utils/require-feature';

// The answers of the MCP procedures while the mcp feature is off: each one checks the session, then
// refuses. The mcp module supplies the procedures of a nixie that has it on.
export function createMcpOffProcedures(context: APIContext) {
  const mcp = apiImplementer.mcp;

  return {
    listServers: mcp.listServers.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('mcp', options.errors.FEATURE_OFF);
    }),

    connect: mcp.connect.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('mcp', options.errors.FEATURE_OFF);
    }),

    finishSignIn: mcp.finishSignIn.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('mcp', options.errors.FEATURE_OFF);
    }),

    readNotices: mcp.readNotices.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      refuseFeature('mcp', options.errors.FEATURE_OFF);
    }),
  };
}
