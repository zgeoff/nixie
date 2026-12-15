import { hostFrameLimitBytes } from '@heynixie/wire/guest';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { countFrameBytes } from './count-frame-bytes';
import type { LoopStep } from './types';

type RequestFrame = Extract<LoopHostFrame, { type: 'request' }>;

export interface FrameOverflow {
  readonly frameBytes: number;
  readonly limitBytes: number;
}

// The guest's decoder refuses a frame past its limit, so the step sends no request whose frame
// passes it. The widest request number stands in for the one not stored yet, so the check bounds
// the frame that leaves. Gives null for a frame within the limit.
export function pickFrameOverflow(
  loop: Pick<LoopStep, 'loop'>,
  body: Pick<RequestFrame, 'profile' | 'input'>,
): FrameOverflow | null {
  const limitBytes = loop.loop.frameLimitBytes ?? hostFrameLimitBytes;

  const frameBytes = countFrameBytes({
    type: 'request',
    request: Number.MAX_SAFE_INTEGER,
    ...body,
  });

  return frameBytes > limitBytes ? { frameBytes, limitBytes } : null;
}
