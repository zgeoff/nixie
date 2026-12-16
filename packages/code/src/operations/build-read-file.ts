import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseFileInput } from '../inputs/parse-file-input.ts';
import { pickScope } from '../state/pick-scope.ts';
import { readStoredFile } from '../state/read-stored-file.ts';
import type { CodeFileInput, ReadFileOutput } from '../types.ts';

// The bytes of a file in the caller's scope, or of one a task sent there, for a client to show.
export function buildReadFile(): Operation<CodeFileInput, ReadFileOutput, string> {
  return operation<CodeFileInput, ReadFileOutput, string>({
    parse: parseFileInput,
    prepare: (_input, _signal, scope) => Promise.resolve(pickScope(scope.context)),
    run(tx, input, scope) {
      const read = readStoredFile(tx, scope, input.file, true);

      if (read.kind !== 'found') {
        return read;
      }

      return {
        kind: 'file',
        name: read.stored.name,
        mediaType: read.stored.mediaType,
        content: Buffer.from(read.stored.content).toString('base64'),
      };
    },
  });
}
