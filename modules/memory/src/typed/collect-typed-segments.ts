import type { OwnerMessage } from '../owner/read-owner-messages';
import { collectTypedRanges } from './collect-typed-ranges';

export function collectTypedSegments(
  message: Pick<OwnerMessage, 'text' | 'spans'>,
): readonly string[] {
  return collectTypedRanges(message).map((range) => message.text.slice(range.start, range.end));
}
