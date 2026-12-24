import { buildFieldSchema } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import { renderModelText } from '../../words/render/render-model-text.ts';
import { renderOutsideText } from '../../words/render/render-outside-text.ts';
import { buildReplacedValue } from '../../words/translate/build-replaced-value.ts';
import { collectFileRefs } from '../schema/collect-file-refs.ts';
import type { FileRefs } from '../schema/collect-file-refs.ts';
import { findValueAt } from '../schema/find-value-at.ts';
import type { PlacedReader, SurfaceParts } from '../types.ts';

export interface ShownValue {
  readonly value: unknown;

  // The files that it names, by their full IDs. In the value each reads as its short ID.
  readonly refs: FileRefs;
}

export interface ShownReader extends PlacedReader {
  // own keeps each field's own name, for a type that words its value itself.
  readonly names: 'shown' | 'own';
}

// A message's value as a model reads it. What a file is called leaves the value, since the loop marks
// each file itself. Text from outside stays in place, fenced, and so does text a model wrote. The
// user's own page needs no block around what a model wrote.
export async function resolveShownValue(
  parts: SurfaceParts,
  type: z.ZodType,
  value: unknown,
  reader: ShownReader,
): Promise<ShownValue> {
  const schema = buildFieldSchema(type, 'output');

  const shown = await parts.host.words.resolveOutput(schema, value, reader);

  const files = shown.files.flatMap((path) => {
    const found = findValueAt(shown.value, path.map(String));

    return isRecord(found) && typeof found['file'] === 'string'
      ? [{ path, value: found['file'] }]
      : [];
  });

  const outside = shown.outside.filter((one) => one.value !== '');

  const modelTexts =
    reader.isForUser === true ? [] : shown.modelTexts.filter((one) => one.value !== '');

  return {
    value: buildReplacedValue(shown.value, [
      ...outside.map((one) => ({
        path: one.path,
        value: renderOutsideText(one.value, parts.host.newFence()),
      })),
      ...modelTexts.map((one) => ({
        path: one.path,
        value: renderModelText(one.value, parts.host.newFence()),
      })),
      ...files,
    ]),
    refs: collectFileRefs(schema, value),
  };
}
