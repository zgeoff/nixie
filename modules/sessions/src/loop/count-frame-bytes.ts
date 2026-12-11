import type { LoopHostFrame } from '@heynixie/wire/loop';

// The bytes of the frame as the guest's decoder counts them: its JSON in UTF-8, which a string's
// length undercounts for each character past ASCII.
export function countFrameBytes(frame: LoopHostFrame): number {
  return Buffer.byteLength(JSON.stringify(frame), 'utf8');
}
