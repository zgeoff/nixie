import type { FakeRun } from './build-fake-code-sandboxes.ts';

// Runs a program of lines: "echo TEXT" prints TEXT and a newline, "write PATH TEXT" writes a file,
// "cat PATH" prints an input file, and "fill N" prints N copies of the letter a.
export function runFakeLines(program: string, files: ReadonlyMap<string, string>): FakeRun {
  const printed: string[] = [];
  const writes: Record<string, string> = {};

  for (const line of program.split('\n')) {
    const [verb = '', first = '', ...rest] = line.split(' ');

    if (verb === 'echo') {
      printed.push(`${[first, ...rest].join(' ')}\n`);
    }

    if (verb === 'write') {
      writes[first] = rest.join(' ');
    }

    if (verb === 'cat') {
      printed.push(files.get(first) ?? '');
    }

    if (verb === 'fill') {
      printed.push('a'.repeat(Number(first)));
    }
  }

  return { stdout: printed.join(''), writes };
}
