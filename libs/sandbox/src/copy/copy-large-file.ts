import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import { runCopyStep } from './run-copy-step.ts';
import type { FolderEnds, FolderEntry } from './types.ts';

interface FilePaths {
  // each holds one byte in each character
  readonly source: string;
  readonly target: string;
}

// An argument of an exec is text, so a path goes as its escaped bytes and the shell builds it again.
// The x keeps a newline at the end of the name.
const PATH_SCRIPT = `path=$(printf %bx "$1"); path=\${path%x}; `;

// The shell opens the file, because the dd of uutils refuses an argument that is not UTF-8.
const READ_SCRIPT = `${PATH_SCRIPT}dd bs=${String(EXEC_OUTPUT_LIMIT_BYTES)} skip="$2" count=1 status=none < "$path"`;

// The mode goes on with the last piece, because a file whose mode forbids writing takes no more.
const MODE_SCRIPT = '{ [ -z "$2" ] || chmod -- "$2" "$path"; }';
const START_SCRIPT = `${PATH_SCRIPT}cat > "$path" && ${MODE_SCRIPT}`;
const APPEND_SCRIPT = `${PATH_SCRIPT}cat >> "$path" && ${MODE_SCRIPT}`;

// Copies a file that no archive holds, in pieces of the most that one exec returns.
export async function copyLargeFile(
  ends: Pick<FolderEnds, 'from' | 'to' | 'signal'>,
  paths: FilePaths,
  entry: FolderEntry,
): Promise<void> {
  const pieces = Math.max(1, Math.ceil(entry.bytes / EXEC_OUTPUT_LIMIT_BYTES));

  for (let index = 0; index < pieces; index += 1) {
    const expectedBytes = Math.min(
      EXEC_OUTPUT_LIMIT_BYTES,
      entry.bytes - index * EXEC_OUTPUT_LIMIT_BYTES,
    );

    const read = await runCopyStep(
      ends.from,
      ['sh', '-c', READ_SCRIPT, 'sh', toEscapedPath(paths.source), String(index)],
      { signal: ends.signal },
    );

    if (read.isCut || read.bytes.byteLength !== expectedBytes) {
      const path = Buffer.from(entry.path, 'latin1').toString();

      throw new Error(`the old disk gave ${String(read.bytes.byteLength)} bytes of ${path}`);
    }

    const script = index === 0 ? START_SCRIPT : APPEND_SCRIPT;
    const mode = index === pieces - 1 ? entry.mode : '';

    await runCopyStep(ends.to, ['sh', '-c', script, 'sh', toEscapedPath(paths.target), mode], {
      stdin: read.bytes,
      signal: ends.signal,
    });
  }
}

// Printable ASCII stays as it is, and every other byte and the backslash become an octal escape.
function toEscapedPath(byteString: string): string {
  return byteString.replaceAll(
    /[^ -~]|\\/gu,
    (byte) => `\\0${(byte.codePointAt(0) ?? 0).toString(8).padStart(3, '0')}`,
  );
}
