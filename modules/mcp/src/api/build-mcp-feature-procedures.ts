import type { FeatureProcedures } from '@heynixie/api';
import type { McpPort } from '../start-mcp';
import { createHostMcpProcedures } from './create-host-mcp-procedures';
import { createMcpProcedures } from './create-mcp-procedures';

// What the mcp feature adds to the API when it is on: its procedures. The port reads null before
// the proxy starts.
export function buildMcpFeatureProcedures(
  readMcp: () => McpPort | null,
): Pick<FeatureProcedures, 'mcp' | 'hostMcp'> {
  return {
    mcp: (context) => createMcpProcedures(context, readMcp),
    hostMcp: () => createHostMcpProcedures(readMcp),
  };
}
