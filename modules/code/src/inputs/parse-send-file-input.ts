import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { SendFileInput } from '../types.ts';

const MAX_CAPTION_LENGTH = 1000;

export function parseSendFileInput(input: unknown): Parsed<SendFileInput> {
  if (!isRecord(input) || typeof input['file'] !== 'string' || input['file'] === '') {
    return { kind: 'invalid', issue: "send { file, caption? } with a file's ID" };
  }

  const caption = input['caption'];

  if (caption === undefined) {
    return { kind: 'valid', input: { file: input['file'] } };
  }

  if (typeof caption !== 'string' || caption === '' || caption.length > MAX_CAPTION_LENGTH) {
    return { kind: 'invalid', issue: 'set caption to plain text of up to 1000 characters' };
  }

  return { kind: 'valid', input: { file: input['file'], caption } };
}
