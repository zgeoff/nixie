import type { ShortIDs } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { renderZonedTime } from '../time/render-zoned-time.ts';
import { buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectMeaningSlots } from './collect-meaning-slots.ts';

// Turns an operation's output into what the model reads: each full ID in an ID field and each record
// in a subject field becomes its short ID, and each time field becomes the time in the zone. An ID
// or a record with no short ID stays whole.
export async function resolveToolOutput(
  schema: unknown,
  output: unknown,
  shortIDs: ShortIDs,
  zone: string,
): Promise<unknown> {
  const replacements: Replacement[] = [];

  for (const slot of collectMeaningSlots(schema, output, 'id')) {
    const shortID = await readAnyShortID(shortIDs, slot.subjectTypes, slot.value);

    if (shortID !== null) {
      replacements.push({ path: slot.path, value: shortID });
    }
  }

  for (const slot of collectMeaningSlots(schema, output, 'subject')) {
    const shortID = await readSubjectShortID(shortIDs, slot.value);

    if (shortID !== null) {
      replacements.push({ path: slot.path, value: shortID });
    }
  }

  for (const slot of collectMeaningSlots(schema, output, 'time')) {
    if (typeof slot.value === 'number') {
      replacements.push({ path: slot.path, value: renderZonedTime(slot.value, zone) });
    }
  }

  return buildReplacedValue(output, replacements);
}

// An ID field of a union may name any of its branches' subject types; the first that holds the ID
// gives its short ID.
async function readAnyShortID(
  shortIDs: ShortIDs,
  subjectTypes: readonly string[],
  id: unknown,
): Promise<string | null> {
  if (typeof id !== 'string') {
    return null;
  }

  for (const type of subjectTypes) {
    const shortID = await shortIDs.readShortID({ type, id });

    if (shortID !== null) {
      return shortID;
    }
  }

  return null;
}

function readSubjectShortID(shortIDs: ShortIDs, value: unknown): Promise<string | null> {
  if (!isRecord(value) || typeof value['type'] !== 'string' || typeof value['id'] !== 'string') {
    return Promise.resolve(null);
  }

  return shortIDs.readShortID({ type: value['type'], id: value['id'] });
}
