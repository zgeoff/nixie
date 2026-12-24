import type { FileAskerTx, FileReader, Files } from '@heynixie/files';
import { CODE_RUN_LIMITS } from '../constants.ts';
import type { CodeRunInput } from '../inputs/code-run-input.ts';
import type { CodeScope } from '../types.ts';
import { collectFileEntries } from './collect-file-entries.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import { readInputSize } from './read-input-size.ts';
import type { OwnedInputs } from './read-owned-inputs.ts';

// Reads what other features own and each file's size, and refuses the first input that fails or a
// total past the limit. It reads no file's bytes.
export async function readRunInputs(
  files: Pick<Files, 'readInfo'>,
  from: FileReader<CodeScope> | FileAskerTx,
  input: CodeRunInput,
  readOwned: () => Promise<OwnedInputs>,
): Promise<OwnedInputs> {
  const measured = await readInputSize(files, from, collectFileEntries(input));

  if (measured.kind === 'refused') {
    return measured;
  }

  const owned = await readOwned();

  if (owned.kind === 'refused') {
    return owned;
  }

  const bytes =
    Buffer.byteLength(input.program) +
    measured.bytes +
    owned.files.reduce((sum, file) => sum + file.content.byteLength, 0);

  if (bytes > CODE_RUN_LIMITS.inputBytes) {
    const size = formatCodeRunSize(bytes);
    const limit = formatCodeRunSize(CODE_RUN_LIMITS.inputBytes);

    return {
      kind: 'refused',
      message: `The inputs come to ${size}, past the limit of ${limit}. Pass fewer or smaller files.`,
    };
  }

  return owned;
}
