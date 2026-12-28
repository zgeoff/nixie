import { isFileNeeded } from '@heynixie/kernel';
import type { InvalidInput, ParsedFile, Service, WiredReadPort } from '@heynixie/kernel';
import type { z } from 'zod';
import type { HeldFiles } from '../life/create-held-files.ts';
import { isOwnUpload } from '../life/is-own-upload.ts';
import type { DamagedRecord, SavedFile } from '../state/read-saved-file.ts';
import type { FileAsker } from '../types.ts';
import { buildInputSchemas, collectInputFiles } from './collect-input-files.ts';
import type { InputFile, InputSchemas } from './collect-input-files.ts';
import { findFileIssue } from './find-file-issue.ts';
import { pickInfo } from './pick-info.ts';

type Saved = SavedFile | DamagedRecord | null;

export interface InputFilesReads {
  readonly heldFiles: HeldFiles;

  // The subject type of a thread, as in the options of the files service.
  readonly threadType: string;
  readonly readForAsker: WiredReadPort<[fileID: string, asker: FileAsker], Saved>;
  readonly readSaved: WiredReadPort<[fileID: string], Saved>;
}

// Holds each field.file() of any input to its types and size, and to what the asker may open.
export function makeCheckInputFiles(reads: InputFilesReads): NonNullable<Service['checkInput']> {
  // By the schema of each operation's input, which never changes while nixie runs.
  const inputSchemas = new WeakMap<z.ZodType, InputSchemas>();

  const resolveInputSchemas = (type: z.ZodType) => {
    const known = inputSchemas.get(type) ?? buildInputSchemas(type);

    inputSchemas.set(type, known);

    return known;
  };

  return async (input) => {
    const tx = input.tx;
    const issues: InvalidInput[] = [];

    const fields = collectInputFiles({
      type: input.schema,
      schemas: resolveInputSchemas(input.schema),
      sent: input.sent,
      parsed: input.value,
    });

    for (const found of fields) {
      const held = reads.heldFiles.get(found.fileID);

      const saved = await reads.readForAsker(tx.wired, found.fileID, tx);

      const isOwn = held !== undefined && isOwnUpload(held, tx.action, reads.threadType);
      const info = isOwn ? held : pickInfo(saved);
      const message = findFileIssue(found, info);

      if (message === null) {
        continue;
      }

      const isNamed = found.isSure || held !== undefined || info !== null;

      // A text that names no file is only a text, unless nothing but a file field takes it. One issue
      // refuses the input, so nothing parses it again to look for more.
      const isText =
        !isNamed &&
        (await reads.readSaved(tx.wired, found.fileID)) === null &&
        (issues.length > 0 || !isNeeded(input, (file) => file.value === found.fileID));

      const isLeft =
        found.isRuleOpen === true &&
        (info === null || issues.length > 0 || !isNeeded(input, (file) => isSameRule(file, found)));

      if (!isText && !isLeft) {
        issues.push({ kind: 'invalid', path: found.path, message });
      }
    }

    return issues;
  };
}

interface SentInput {
  readonly schema: z.ZodType;
  readonly sent: unknown;
}

function isNeeded(input: SentInput, isAsked: (file: ParsedFile) => boolean): boolean {
  return isFileNeeded(input.schema, input.sent, isAsked);
}

function isSameRule(file: ParsedFile, field: InputFile): boolean {
  return (
    file.value === field.fileID &&
    file.maxBytes === field.maxBytes &&
    JSON.stringify(file.mediaTypes) === JSON.stringify(field.mediaTypes)
  );
}
