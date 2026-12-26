import { TEXT_MARKS } from '../constants.ts';
import { collectNameChanges } from '../names/collect-name-changes.ts';
import { parseZonedTime } from '../time/parse-zoned-time.ts';
import type { BoundShortIDs, TranslatedInput } from '../types.ts';
import { buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFieldSlots } from './collect-field-slots.ts';
import { collectFileSlots } from './collect-file-slots.ts';

export interface InputReads {
  readonly shortIDs: BoundShortIDs;

  // The type of a file's subject, or null for a nixie that keeps no files.
  readonly fileType: string | null;
  readonly readZone: () => Promise<string>;
}

// The operation judges a value in an ID field that is no short ID, while a subject field, which can
// hold only a record, takes nothing but a short ID. A short ID of another subject type is refused.
// Each field that a model reads by another name gets its own name back first.
export async function resolveInput(
  schema: unknown,
  written: unknown,
  reads: InputReads,
): Promise<TranslatedInput> {
  const input = buildReplacedValue(written, collectNameChanges(schema, written, 'to-own'));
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

    if (subject?.type !== reads.fileType && !slot.isSure) {
      continue;
    }

    if (subject === null) {
      issues.push({
        path: slot.path,
        message: 'is no ID nixie knows. Copy it from the result or message that showed it',
      });
    } else if (subject.type === reads.fileType) {
      replacements.push({ path: slot.path, value: subject.id, isName: slot.isName });
    } else {
      issues.push({ path: slot.path, message: 'is the ID of something else' });
    }
  }

  for (const slot of collectFieldSlots(schema, input, 'subject')) {
    const subject = typeof slot.value === 'string' ? await shortIDs.resolve(slot.value) : null;

    if (subject === null) {
      issues.push({
        path: slot.path,
        message: 'is no ID nixie knows. Copy it from the result or message that showed it',
      });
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
