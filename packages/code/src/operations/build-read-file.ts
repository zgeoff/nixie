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
      const stored = readStoredFile(tx, scope, input.file, true);

      return stored === undefined
        ? { kind: 'not-found' }
        : {
            kind: 'file',
            name: stored.name,
            mediaType: stored.mediaType,
            content: Buffer.from(stored.content).toString('base64'),
          };
    },
  });
}
