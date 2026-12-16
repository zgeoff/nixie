import { bundle } from '@heynixie/core';
import type { Speech } from '@heynixie/voice';
import { voice } from '@heynixie/voice';
import { attachCalls } from './attach-calls.ts';

// Calls on one speech provider. Each call may reach only the operations in scope, which can belong
// to features outside this bundle; start fails when one is missing.
export function phoneCalls(speech: Speech, scope: readonly string[]) {
  const calls = voice(speech);

  // a copy, so a change to the caller's list after startup can't widen what a call reaches
  const fixedScope = Object.freeze([...scope]);

  return bundle({
    features: [calls],
    resources: [speech],
    attach: (app, life) => attachCalls(life, calls, app, fixedScope),
  });
}
