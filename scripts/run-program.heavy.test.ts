import { expect, test } from 'bun:test';
import { runProgram } from './run-program.ts';

test('it returns the exit code and the output of a program', () => {
  const result = runProgram(['sh', '-c', 'cat; echo late >&2; exit 3'], {
    cwd: import.meta.dir,
    env: { PATH: process.env['PATH'] },
    stdin: 'kettle',
  });

  expect(result).toStrictEqual({ exitCode: 3, stdout: 'kettle', stderr: 'late\n' });
});

test('it reports a program that a signal ended as failed', () => {
  const result = runProgram(['sh', '-c', 'kill -9 $$'], {
    cwd: import.meta.dir,
    env: { PATH: process.env['PATH'] },
  });

  expect(result).toStrictEqual({ exitCode: 1, stdout: '', stderr: '' });
});
