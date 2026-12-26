import { isRecord } from '@zgeoff/std';
import { collectSchemaParts } from './collect-schema-parts.ts';
import { hasFileMark } from './has-file-mark.ts';

// Whether a JSON Schema marks a file where a value doesn't show it: under a pattern of keys, or in a
// field that takes text too.
export function hasUnclearFileMark(schema: unknown): boolean {
  if (!isRecord(schema)) {
    return false;
  }

  const patterns = schema['patternProperties'];
  const choices = collectChoices(schema);

  return (
    (isRecord(patterns) && Object.values(patterns).some((part) => hasFileMark(part))) ||
    (choices.some((choice) => isFile(choice)) && choices.some((choice) => isText(choice))) ||
    collectSchemaParts(schema).some((part) => hasUnclearFileMark(part))
  );
}

// What a value may be, with each choice inside a choice in its place.
function collectChoices(schema: unknown): readonly unknown[] {
  const branches = isRecord(schema)
    ? [schema['anyOf'], schema['oneOf']].flatMap((list): readonly unknown[] =>
        Array.isArray(list) ? list : [],
      )
    : [];

  return branches.length === 0 ? [schema] : branches.flatMap((branch) => collectChoices(branch));
}

function isFile(schema: unknown): boolean {
  return isRecord(schema) && schema['field'] === 'file';
}

// A text that a transform changes has no type here.
function isText(schema: unknown): boolean {
  return (
    isRecord(schema) &&
    !isFile(schema) &&
    (schema['type'] === undefined || schema['type'] === 'string')
  );
}
