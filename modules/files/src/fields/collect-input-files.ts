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

// Each file an input names. The sent input shows the branch of a choice, and the parsed one holds
// each default. A file that neither shows, such as one in a set, shows as the type parses.
export function collectInputFiles(input: InputFilesRead): readonly FileField[] {
  const parsed = collectFileFields(input.schemas.parsed, input.parsed);

  const byKey = new Map(parsed.map((field) => [buildFieldKey(field), field.fileID]));

  // Where the parser changed a file's ID, the parsed one counts here.
  const sent = collectFileFields(input.schemas.sent, input.sent).filter((field) => {
    const fileID = byKey.get(buildFieldKey(field));

    return fileID === undefined || fileID === field.fileID;
  });

  const defaults = collectFileFields(input.schemas.parsed, input.parsed, {
    isEveryBranch: true,
  }).filter((field) => !byKey.has(buildFieldKey(field)) && !hasPath(input.sent, field.path));

  const found = [...parsed, ...sent, ...defaults];

  const fileIDs = new Set(found.map((field) => field.fileID));

  const unseen = collectParsedFiles(input.type, input.sent)
    .filter((file) => !fileIDs.has(file.value))
    .map((file) => ({
      path: [],
      fileID: file.value,
      mediaTypes: file.mediaTypes,
      maxBytes: file.maxBytes,
      isShown: false,
      isSure: false,
      isName: false,
    }));

  // The files that only the parse showed share a path and differ, so nothing merges them.
  return [...mergeFileFields(found), ...unseen];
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
