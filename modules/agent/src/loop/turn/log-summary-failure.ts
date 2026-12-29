import type { RequestEnded, Stop } from '../../types.ts';
import type { StepRun } from './types.ts';

interface RejectedSummary {
  readonly stop: Stop;
  readonly hasCalls: boolean;
  readonly maxTokens?: number;
}

export function logSummaryFailure(
  run: StepRun,
  ended: Pick<RequestEnded, 'requestID' | 'sentTo' | 'error' | 'usage'>,
  answer?: RejectedSummary,
): void {
  run.ctx.log(
    'agent.summary_failed',
    {
      threadID: run.thread.threadID,
      requestID: ended.requestID,
      provider: ended.sentTo.provider,
      model: ended.sentTo.model,
      error: ended.error,
      ...answer,
      ...ended.usage,
    },
    'warn',
  );
}
