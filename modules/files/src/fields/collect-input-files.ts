import { buildFieldSchema, collectParsedFiles } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { z } from 'zod';
import { buildFieldKey, collectFileFields, mergeFileFields } from './collect-file-fields.ts';
import type { FileField } from './collect-file-fields.ts';

export interface InputSchemas {
  readonly sent: unknown;
  readonly parsed: unknown;
}

export interface InputFilesRead {
  readonly type: z.ZodType;
  readonly schemas: InputSchemas;
  readonly sent: unknown;
  readonly parsed: unknown;
}

// The type's schema of the input as it is sent, and of what the parser makes of it.
export function buildInputSchemas(type: z.ZodType): InputSchemas {
  return { sent: buildFieldSchema(type, 'input'), parsed: buildFieldSchema(type, 'output') };
}

export interface InputFile extends FileField {
  // The rule may be that of a branch the parser left, for a file that another field names.
  readonly isRuleOpen?: true;
}

// Each file an input names. The sent input shows the branch of a choice, and the parsed one holds
// each default. A file that neither shows, such as one in a set, shows as the type parses.
export function collectInputFiles(input: InputFilesRead): readonly InputFile[] {
  const seen = collectSeenFiles(input);
  const byFileID = Map.groupBy(seen, (field) => field.fileID);

  const byRule = new Map(
    collectParsedFiles(input.type, input.sent).map((file) => [JSON.stringify(file), file]),
  );

  const noted = [...byRule.values()].map((file) => ({
    path: [],
    fileID: file.value,
    mediaTypes: file.mediaTypes,
    maxBytes: file.maxBytes,
    isShown: false,
    isSure: false,
    isName: false,
  }));

  const hidden = noted.flatMap((file) => {
    const named = byFileID.get(file.fileID) ?? [];

    if (named.some((field) => isCovered(file, field))) {
      return [];
    }

    const [first] = named;

    return [first === undefined ? file : { ...file, path: first.path, isRuleOpen: true as const }];
  });

  // Files that only the parse showed share a path and differ, so nothing merges them.
  return [...seen, ...hidden];
}

function collectSeenFiles(input: InputFilesRead): readonly FileField[] {
  const parsed = collectFileFields(input.schemas.parsed, input.parsed);

  const byKey = new Map(parsed.map((field) => [buildFieldKey(field), field.fileID]));

  // Where the parser changed a file's ID, the parsed one counts here.
  const sent = collectFileFields(input.schemas.sent, input.sent).filter((field) => {
    const fileID = byKey.get(buildFieldKey(field));

    return fileID === undefined || fileID === field.fileID;
  });

  // Any branch of a choice may have given a default, so one is held to the rule of each.
  const defaults = collectFileFields(input.schemas.parsed, input.parsed, {
    isEveryBranch: true,
  }).filter((field) => !hasPath(input.sent, field.path));

  return mergeFileFields([...parsed, ...sent, ...defaults]);
}

function hasPath(value: unknown, path: FileField['path']): boolean {
  let node = value;

  for (const step of path) {
    if (Array.isArray(node)) {
      node = node[Number(step)];
    } else if (isRecord(node) && Object.hasOwn(node, step)) {
      node = node[step];
    } else {
      return false;
    }
  }

  return node !== undefined;
}

// Whether the field already holds the file to a rule as tight as the other's.
function isCovered(file: FileField, field: FileField): boolean {
  const [both] = mergeFileFields([field, { ...file, path: field.path, isName: field.isName }]);

  return (
    both?.maxBytes === field.maxBytes &&
    JSON.stringify(both.mediaTypes) === JSON.stringify(field.mediaTypes)
  );
}
