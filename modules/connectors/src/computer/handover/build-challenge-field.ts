import type { JSONObject } from '@heynixie/log/records';
import type { ComputerChallenge } from '@heynixie/wire/computer';
import type { ChallengeReason } from '../finish-challenge';
import { challengeLine, challengeReasonLine } from './challenge-line';

export function buildChallengeField(
  challenge: ComputerChallenge | null,
  reason: ChallengeReason | undefined,
): JSONObject {
  if (challenge === null) {
    return {};
  }

  return {
    challenge:
      reason === undefined ? challengeLine : `${challengeLine} ${challengeReasonLine(reason)}`,
  };
}
