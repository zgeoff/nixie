import { parseStored } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import { z } from 'zod';
import { MCP_KINDS } from '../constants.ts';
import type { ConnectedServer } from '../types.ts';

const connected = z.object({
  name: z.string(),
  connectedBy: z.string(),
  keyRef: z.string(),
  address: z.object({ url: z.string(), origin: z.string(), path: z.string() }),
});

export function parseConnected(connectionID: string, payload: unknown): ConnectedServer {
  const parsed = parseStored(MCP_KINDS.connected, connected, payload);

  return {
    name: parsed.name,
    connectionID,
    connectedBy: toTagged<ActionID>(parsed.connectedBy),
    address: parsed.address,
    keyRef: parsed.keyRef,
    tools: null,
  };
}
