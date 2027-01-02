import type { Reach } from './types.ts';

export function isOwnMaker(reach: Reach, agentID: string | null): boolean {
  return reach.kind === 'every' || reach.agentID === agentID;
}
