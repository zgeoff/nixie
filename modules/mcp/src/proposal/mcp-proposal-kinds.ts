import type { AddedProposalKind } from '@heynixie/proposals';
import { mapMcpProposalRecord } from './map-mcp-proposal-record';

// The kind of proposal that holds an MCP server or a tool, which the server adds when the mcp
// section is set.
export const mcpProposalKinds: readonly AddedProposalKind[] = [
  { family: 'mcp', label: 'MCP change', mapRecord: mapMcpProposalRecord },
];
