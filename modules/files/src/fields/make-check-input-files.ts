import type { InvalidInput, Service, WiredReadPort } from '@heynixie/kernel';
import type { z } from 'zod';
import type { HeldFiles } from '../life/create-held-files.ts';
import { isOwnUpload } from '../life/is-own-upload.ts';
import type { DamagedRecord, SavedFile } from '../state/read-saved-file.ts';
import type { FileAsker } from '../types.ts';
import { buildInputSchemas, collectInputFiles } from './collect-input-files.ts';
import type { InputSchemas } from './collect-input-files.ts';
import { findFileIssue } from './find-file-issue.ts';
import { pickInfo } from './pick-info.ts';

type Saved = SavedFile | DamagedRecord | null;

export interface InputFilesReads {
  readonly heldFiles: HeldFiles;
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

      const info = held !== undefined && isOwnUpload(held, tx.action) ? held : pickInfo(saved);

      // A field that takes a file or a text holds a text, unless it names a file.
      if (info === null && !found.isSure && held === undefined) {
        const named = await reads.readSaved(tx.wired, found.fileID);

        if (named === null) {
          continue;
        }
      }

      const message = findFileIssue(found, info);

      if (message !== null) {
        issues.push({ kind: 'invalid', path: found.path, message });
      }
    }

    return issues;
  };
}
