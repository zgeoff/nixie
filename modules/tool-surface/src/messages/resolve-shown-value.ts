import { buildReplacedValue, renderOutsideText } from '@heynixie/agent';
import { collectMarkedValues } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { findValueAt } from '../schema/find-value-at.ts';
import type { PlacedReader, SurfaceParts } from '../types.ts';
import type { MessageFile } from './types.ts';

export interface ShownValue {
  readonly value: unknown;

  // The files that the thread may still open. In the value each reads as its short ID.
  readonly files: readonly MessageFile[];
}

// A message's value as a model reads it. Its files leave the value for lines of their own, and text
// from outside stays in place, fenced.
export async function resolveShownValue(
  parts: SurfaceParts,
  type: z.ZodType,
  value: unknown,
  reader: PlacedReader,
): Promise<ShownValue> {
  const schema = z.toJSONSchema(type, { io: 'output', unrepresentable: 'any' });

  const shown = await parts.host.words.resolveOutput(schema, value, reader);

  const files = collectMarkedValues(schema, value).flatMap((marked) => {
    const found =
      marked.mark.kind === 'file' ? findValueAt(shown.value, marked.path.map(String)) : null;

    return isMessageFile(found) ? [{ path: marked.path, file: found }] : [];
  });

  const outside = shown.outside.filter((one) => one.value !== '');

  return {
    value: buildReplacedValue(shown.value, [
      ...outside.map((one) => ({
        path: one.path,
        value: renderOutsideText(one.value, parts.host.newFence()),
      })),
      ...files.map((one) => ({ path: one.path, value: one.file.file })),
    ]),
    files: files.map((one) => one.file),
  };
}

function isMessageFile(value: unknown): value is MessageFile {
  if (!isRecord(value) || typeof value['file'] !== 'string') {
    return false;
  }

  return (
    value['isDamaged'] === true ||
    (typeof value['name'] === 'string' &&
      typeof value['mediaType'] === 'string' &&
      typeof value['bytes'] === 'number')
  );
}
