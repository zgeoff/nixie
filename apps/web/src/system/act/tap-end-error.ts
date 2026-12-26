import type { TapAnswer } from '@heynixie/contract';
import type { TapEnd } from './types.ts';

// A press that did nothing, because no passkey tap allowed it.
export class TapEndError extends Error {
  readonly end: TapEnd | Extract<TapAnswer, { kind: 'needs-tap' }>;

  constructor(operation: string, end: TapEndError['end']) {
    super(`${operation} ended ${end.kind}`);

    this.name = 'TapEndError';
    this.end = end;
  }
}
