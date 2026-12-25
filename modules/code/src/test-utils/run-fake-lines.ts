import type { FakeRun } from './create-fake-code-runtime.ts';

const PNG_OF_ONE_PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Runs a program of lines: "echo TEXT" prints TEXT and a newline, "write PATH TEXT" writes a file,
// "draw PATH" writes a PNG, "cat PATH" prints an input file, and "fill N" prints N copies of the
// letter a. "exit N" ends the program with that code.
export function runFakeLines(program: string, files: ReadonlyMap<string, string>): FakeRun {
  const printed: string[] = [];
  const writes: Record<string, string> = {};
  let exitCode: number | null = null;

  for (const line of program.split('\n')) {
    const [verb = '', first = '', ...rest] = line.split(' ');

    if (verb === 'echo') {
      printed.push(`${[first, ...rest].join(' ')}\n`);
    }

    if (verb === 'write') {
      writes[first] = rest.join(' ');
    }

    if (verb === 'draw') {
      writes[first] = `base64:${PNG_OF_ONE_PIXEL}`;
    }

    if (verb === 'cat') {
      printed.push(files.get(first) ?? '');
    }

    if (verb === 'exit') {
      exitCode = Number(first);
      break;
    }

    if (verb === 'fill') {
      printed.push('a'.repeat(Number(first)));
    }
  }

  return { stdout: printed.join(''), writes, ...(exitCode === null ? {} : { exitCode }) };
}
