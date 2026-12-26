import type { ConnectedServer } from '../types.ts';
import type { CallIntent } from './types.ts';

// What changed of a tool since a call of it was made, by the call's place in the log, or null for nothing.
// The card that waited named no change, so a yes to it says nothing of one.
export function pickChangeSince(
  server: Pick<ConnectedServer, 'addressSeq' | 'toolSeqs'>,
  toolName: string,
  startedSeq: number,
): CallIntent['changed'] {
  if (server.addressSeq > startedSeq) {
    return 'address';
  }

  return (server.toolSeqs.get(toolName) ?? 0) > startedSeq ? 'tool' : null;
}
