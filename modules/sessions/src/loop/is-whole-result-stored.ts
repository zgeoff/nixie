import { isDeepStrictEqual } from 'node:util';
import type { KeyedResult } from '@heynixie/tools/run';

// The result record holds what the model reads, unless the tool stored a record of its own in its
// place, such as one with only metadata. Only then can the model read the whole result back.
export function isWholeResultStored(settled: KeyedResult['settled']): boolean {
  return settled.reply.kind === 'text'
    ? settled.content['message'] === settled.reply.text
    : isDeepStrictEqual(settled.content['result'], settled.reply.result);
}
