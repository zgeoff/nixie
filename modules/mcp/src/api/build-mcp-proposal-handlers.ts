import type { ProposalContext, ProposalKindHandler } from '@heynixie/proposals';
import invariant from 'tiny-invariant';
import { makeMcpProposalHandler } from '../proposal/make-mcp-proposal-handler';
import type { McpPort } from '../start-mcp';

// The kind of proposal that holds a server or a tool, for the API to add to its own kinds when the
// mcp feature is on. The port reads null before the proxy starts.
export function buildMcpProposalHandlers(
  readMcp: () => McpPort | null,
): (context: ProposalContext) => readonly ProposalKindHandler[] {
  return (context) => [
    makeMcpProposalHandler({
      log: context.log,
      definitions: context.definitions,
      now: () => context.clock.now(),
      removeCredentials: async (credentialIDs) => {
        const port = readMcp();

        invariant(port, 'an mcp proposal that removes credentials answers after the proxy starts');

        await port.forgetGrants(credentialIDs);
      },
    }),
  ];
}
