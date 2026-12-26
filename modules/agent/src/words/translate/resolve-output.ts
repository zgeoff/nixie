import { isRecord } from '@zgeoff/std';
import type { ThreadFileInfo } from '../../types.ts';
import { MODEL_TEXT_MARK, OUTSIDE_TEXT_MARK } from '../constants.ts';
import { collectNameChanges } from '../names/collect-name-changes.ts';
import { renderZonedTime } from '../time/render-zoned-time.ts';
import type { BoundShortIDs, DamagedFile, MarkedWords, ShownOutput, ValuePath } from '../types.ts';
import { buildReplacedPath, buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFieldSlots } from './collect-field-slots.ts';
import { resolveShownFiles } from './resolve-shown-files.ts';

export interface OutputReads {
  readonly shortIDs: BoundShortIDs;

  // The type of a file's subject, or null for a nixie that keeps no files.
  readonly fileType: string | null;
  readonly readZone: () => Promise<string>;
  readonly times: 'shown' | 'exact';
  readonly names: 'shown' | 'own';

  // null for a file that shows by its ID alone.
  readonly readFile: (fileID: string) => Promise<ThreadFileInfo | DamagedFile | null>;
}

// Turns an operation's output into what a model reads. An ID or a record with no short ID stays
// whole. Every read comes before a time is worded, so a time that no words can show is never taken for
// a read that failed.
export async function resolveOutput(
  schema: unknown,
  output: unknown,
  reads: OutputReads,
): Promise<ShownOutput> {
  const replacements: Replacement[] = [];

  for (const slot of collectFieldSlots(schema, output, 'id')) {
    const shortID = await readAnyShortID(reads.shortIDs, slot.subjectTypes, slot.value);

    if (shortID !== null) {
      replacements.push({ path: slot.path, value: shortID });
    }
  }

  for (const slot of collectFieldSlots(schema, output, 'subject')) {
    const shortID = await readSubjectShortID(reads.shortIDs, slot.value);

    if (shortID !== null) {
      replacements.push({ path: slot.path, value: shortID });
    }
  }

  const files = await resolveShownFiles(schema, output, reads);

  const times = collectFieldSlots(schema, output, 'time');
  const zone = times.length === 0 ? '' : await reads.readZone();

  for (const slot of times) {
    if (typeof slot.value === 'number') {
      replacements.push({ path: slot.path, value: renderZonedTime(slot.value, zone, reads.times) });
    }
  }

  const outside = collectMarkedWords(schema, output, OUTSIDE_TEXT_MARK);

  const modelTexts = collectMarkedWords(schema, output, MODEL_TEXT_MARK).filter(
    (words) => !outside.some((outer) => isWithin(words.path, outer.path)),
  );

  const all = [
    ...replacements,
    ...files.replacements,
    ...(reads.names === 'own' ? [] : collectNameChanges(schema, output, 'to-shown')),
  ];

  const toShown = (path: ValuePath) => buildReplacedPath(output, path, all);
  const toShownWords = (words: MarkedWords) => ({ path: toShown(words.path), value: words.value });

  return {
    value: buildReplacedValue(output, all),
    files: files.replacements
      .filter((file) => isRecord(file.value))
      .map((file) => toShown(file.path)),
    outside: [...outside, ...files.names].map((words) => toShownWords(words)),
    modelTexts: modelTexts.map((words) => toShownWords(words)),
  };
}

// An ID field of a union may name any of its branches' subject types; the first that holds the ID
// gives its short ID.
async function readAnyShortID(
  shortIDs: BoundShortIDs,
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

function readSubjectShortID(shortIDs: BoundShortIDs, value: unknown): Promise<string | null> {
  if (!isRecord(value) || typeof value['type'] !== 'string' || typeof value['id'] !== 'string') {
    return Promise.resolve(null);
  }

  return shortIDs.readShortID({ type: value['type'], id: value['id'] });
}

// Any branch of a union that marks the text counts, so no text shows as nixie's own by a guess.
function collectMarkedWords(schema: unknown, output: unknown, mark: string): MarkedWords[] {
  return collectFieldSlots(schema, output, mark, 'any-branch').map((slot) => ({
    path: slot.path,
    value: typeof slot.value === 'string' ? slot.value : JSON.stringify(slot.value),
  }));
}

function isWithin(path: ValuePath, outer: ValuePath): boolean {
  return outer.every((step, index) => path[index] === step);
}
