import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { z } from 'zod';
import { OUTSIDE_TEXT_MARK } from '../constants.ts';
import { renderOutsideText } from '../render/render-outside-text.ts';
import { buildReplacedValue } from '../translate/build-replaced-value.ts';
import type { Replacement } from '../translate/build-replaced-value.ts';
import { collectFieldSlots } from '../translate/collect-field-slots.ts';
import { resolveToolOutput } from '../translate/resolve-tool-output.ts';
import type { ToolSurfaceOptions } from '../types.ts';
import type { MessageFile } from './types.ts';

export interface ValueReader extends Pick<ToolSurfaceOptions, 'shortIDs' | 'zone' | 'readFile'> {
  readonly threadID: string;
}

export interface ShownValue {
  readonly value: unknown;

  // The files that the thread may still open. In the value each reads as its short ID.
  readonly files: readonly MessageFile[];
}

// A message's value as a model reads it, by the marks on its schema.
export async function resolveShownValue(
  type: z.ZodType,
  value: unknown,
  reader: ValueReader,
): Promise<ShownValue> {
  const schema = z.toJSONSchema(type, { io: 'output', unrepresentable: 'any' });

  const translated = await resolveToolOutput(schema, value, reader.shortIDs, reader.zone());

  const files: MessageFile[] = [];
  const replacements: Replacement[] = [];

  for (const slot of collectFieldSlots(schema, value, 'file', 'first-branch')) {
    if (typeof slot.value !== 'string') {
      continue;
    }

    const shortID = await reader.shortIDs.readShortID({ type: FILE_SUBJECT_TYPE, id: slot.value });
    const file = await reader.readFile?.(reader.threadID, slot.value);

    if (shortID !== null) {
      replacements.push({ path: slot.path, value: shortID });
    }

    if (shortID !== null && file !== null && file !== undefined) {
      files.push({ ...file, shortID });
    }
  }

  for (const slot of collectFieldSlots(schema, value, OUTSIDE_TEXT_MARK, 'any-branch')) {
    if (typeof slot.value === 'string' && slot.value !== '') {
      replacements.push({ path: slot.path, value: renderOutsideText(slot.value) });
    }
  }

  return { value: buildReplacedValue(translated, replacements), files };
}
