import { startTestAPI } from '@heynixie/api/test-utils';
import { buildMcpFeatureProcedures } from '../api/build-mcp-feature-procedures';
import { buildMcpProposalHandlers } from '../api/build-mcp-proposal-handlers';
import type { McpPort } from '../start-mcp';

type StartTestAPI = typeof startTestAPI;

// The API of a nixie whose config has the mcp section: the MCP procedures and the kind of proposal
// that holds a server or a tool are mounted over the proxy that the test sets.
export async function startTestMcpAPI(
  ...args: Parameters<StartTestAPI>
): Promise<Awaited<ReturnType<StartTestAPI>> & { readonly setMcp: (port: McpPort) => void }> {
  const [settings, options] = args;
  const holder: { port: McpPort | null } = { port: null };

  const api = await startTestAPI(settings, {
    ...options,
    features: [...(options?.features ?? []), 'mcp'],
    extend: (base) => {
      const added = options?.extend?.(base);

      return {
        collectProposalHandlers: buildMcpProposalHandlers(() => holder.port),
        readFeatureProcedures: () => ({
          ...added?.readFeatureProcedures?.(),
          ...buildMcpFeatureProcedures(() => holder.port),
        }),
      };
    },
  });

  return Object.assign(api, {
    setMcp: (port: McpPort) => {
      holder.port = port;
    },
  });
}
