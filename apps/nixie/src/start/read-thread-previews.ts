import type { AgentService } from '@heynixie/agent';
import type { WirePreview } from '@heynixie/contract';

type TurnReads = Pick<AgentService, 'readOpenTurnID' | 'readModelWait' | 'readRetry'>;

// The thread's open turn, then its wait for the model, because the start of a turn ends a wait on the
// page. None while no turn is open.
export async function readThreadPreviews(
  agent: TurnReads,
  threadID: string,
): Promise<readonly WirePreview[]> {
  const turnID = await agent.readOpenTurnID(threadID);

  if (turnID === null) {
    return [];
  }

  const opened = [{ kind: 'turn-started', threadID, turnID } as const];

  // A turn whose model can't be reached tries nothing at its retry's time.
  const waitsFor = agent.readModelWait(threadID);

  if (waitsFor !== null) {
    return [...opened, { kind: 'model-wait', threadID, waitsFor }];
  }

  const retry = await agent.readRetry(threadID);

  return [
    ...opened,
    ...(retry === null ? [] : [{ kind: 'retry-wait', threadID, ...retry } as const]),
  ];
}
