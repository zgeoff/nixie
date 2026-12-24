import { FILE_SUBJECT_TYPE, TEXT_MARKS } from '../constants.ts';
import { parseZonedTime } from '../time/parse-zoned-time.ts';
import type { BoundShortIDs, TranslatedInput } from '../types.ts';
import { buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFieldSlots } from './collect-field-slots.ts';
import { collectFileSlots } from './collect-file-slots.ts';

export interface InputReads {
  readonly shortIDs: BoundShortIDs;
  readonly readZone: () => Promise<string>;
}

// An ID field passes on a value that is no short ID for the operation to judge, while a subject
// field can hold only a record, so it takes nothing but a short ID. A short ID of another subject
// type is refused, so one kind of ID never passes for another. A file field takes only a file's.
export async function resolveInput(
  schema: unknown,
  input: unknown,
  reads: InputReads,
): Promise<TranslatedInput> {
  const shortIDs = reads.shortIDs;
  const replacements: Replacement[] = [];
  const issues: { path: Replacement['path']; message: string }[] = [];

  for (const slot of collectFieldSlots(schema, input, 'id')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject !== null && !slot.subjectTypes.includes(subject.type)) {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    } else if (subject !== null) {
      replacements.push({ path: slot.path, value: subject.id });
    }
  }

  for (const slot of collectFileSlots(schema, input, TEXT_MARKS)) {
    const subject = await shortIDs.resolve(slot.value);

    if (subject?.type !== FILE_SUBJECT_TYPE && !slot.isSure) {
      continue;
    }

    if (subject === null) {
      issues.push({ path: slot.path, message: 'is no short ID nixie knows' });
    } else if (subject.type === FILE_SUBJECT_TYPE) {
      replacements.push({ path: slot.path, value: subject.id, isName: slot.isName });
    } else {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    }
  }

  for (const slot of collectFieldSlots(schema, input, 'subject')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject === null) {
      issues.push({ path: slot.path, message: 'is no short ID nixie knows' });
    } else if (slot.subjectTypes.length > 0 && !slot.subjectTypes.includes(subject.type)) {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    } else {
      replacements.push({ path: slot.path, value: { type: subject.type, id: subject.id } });
    }
  }

  const times = collectFieldSlots(schema, input, 'time');
  const zone = times.length === 0 ? '' : await reads.readZone();

  for (const slot of times) {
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
