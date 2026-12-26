import { MOMENTS_CLEAR_KEY } from '../constants.ts';
import type { MomentBody } from './build-moment-items.ts';

// What a version holds in clear for the table of stretches, so a rebuild opens no payload.
export function buildMomentClear(body: MomentBody) {
  return {
    clear: {
      [MOMENTS_CLEAR_KEY]: {
        threadID: body.threadID,
        firstSeq: body.firstSeq,
        lastSeq: body.lastSeq,
        reflectionCount: body.reflections.length,
      },
    },
  };
}
