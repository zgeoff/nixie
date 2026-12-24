import type { OutputOf } from '@heynixie/contract';
import { isMatching } from 'ts-pattern';

// Whether nixie kept words of the action back, because the assistant marked them private.
export function hasPrivateContents(read: OutputOf<'kernel.result'>): boolean {
  return read.input.kind === 'private' || isMatching({ isPrivate: true }, read.result);
}
