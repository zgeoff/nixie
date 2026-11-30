import type { JSONObject } from '@heynixie/log/records';
import type { CheckerAnswer } from '@heynixie/sessions/checker-types';

export function toCheckerJSON(answer: CheckerAnswer, snapshotHash: string): JSONObject {
  return { verdict: answer.verdict, model: answer.model, failure: answer.failure, snapshotHash };
}
