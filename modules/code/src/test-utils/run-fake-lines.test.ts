import { expect, test } from 'bun:test';
import { runFakeLines } from './run-fake-lines.ts';

test.each([
  {
    verb: 'echo',
    program: 'echo kale chard',
    files: {},
    expected: { stdout: 'kale chard\n', writes: {} },
  },
  {
    verb: 'write',
    program: 'write out/a.csv pea,3',
    files: {},
    expected: { stdout: '', writes: { 'out/a.csv': 'pea,3' } },
  },
  {
    verb: 'cat',
    program: 'cat in.txt',
    files: { 'in.txt': 'leek' },
    expected: { stdout: 'leek', writes: {} },
  },
  { verb: 'fill', program: 'fill 3', files: {}, expected: { stdout: 'aaa', writes: {} } },
  {
    verb: 'exit',
    program: 'exit 3\necho beans',
    files: {},
    expected: { stdout: '', writes: {}, exitCode: 3 },
  },
])('it runs a $verb line', (row) => {
  const files = new Map(Object.entries(row.files));

  expect(runFakeLines(row.program, files)).toStrictEqual(row.expected);
});

test('it runs each line of a program in order', () => {
  expect(runFakeLines('echo one\nwrite out/b.txt two\necho three', new Map())).toStrictEqual({
    stdout: 'one\nthree\n',
    writes: { 'out/b.txt': 'two' },
  });
});
