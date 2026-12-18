import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { ShortIDs } from '@heynixie/kernel';
import { parseZonedTime } from '../time/parse-zoned-time.ts';
import type { Translated } from '../types.ts';
import { buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectMeaningSlots } from './collect-meaning-slots.ts';

// An ID field passes on a value that is no short ID for the operation to judge, while a subject
// field can hold only a record, so it takes nothing but a short ID. A short ID of another subject
// type is refused, so one kind of ID never passes for another.
export async function resolveToolInput(
  schema: unknown,
  input: unknown,
  shortIDs: ShortIDs,
  zone: string,
): Promise<Translated> {
  const replacements: Replacement[] = [];
  const issues: { path: Replacement['path']; message: string }[] = [];

  for (const slot of collectMeaningSlots(schema, input, 'id')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject !== null && !slot.subjectTypes.includes(subject.type)) {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    } else if (subject !== null) {
      replacements.push({ path: slot.path, value: subject.id });
    }
  }

  // A value that is no short ID goes on, for the operation to find no file by it.
  for (const slot of collectMeaningSlots(schema, input, 'file')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject !== null && subject.type !== FILE_SUBJECT_TYPE) {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    } else if (subject !== null) {
      replacements.push({ path: slot.path, value: subject.id });
    }
  }

  for (const slot of collectMeaningSlots(schema, input, 'subject')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject === null) {
      issues.push({ path: slot.path, message: 'is no short ID nixie knows' });
    } else if (slot.subjectTypes.length > 0 && !slot.subjectTypes.includes(subject.type)) {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    } else {
      replacements.push({ path: slot.path, value: { type: subject.type, id: subject.id } });
    }
  }

  for (const slot of collectMeaningSlots(schema, input, 'time')) {
    const parsed = typeof slot.value === 'string' ? parseZonedTime(slot.value, zone) : null;

    if (parsed?.kind === 'invalid') {
      issues.push({ path: slot.path, message: parsed.message });
    } else if (parsed !== null) {
      replacements.push({ path: slot.path, value: parsed.atMs });
    }
  }

  return issues.length > 0
    ? { kind: 'invalid', issues }
    : { kind: 'translated', value: buildReplacedValue(input, replacements) };
}
