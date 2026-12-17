import { expect, test } from 'bun:test';
import { parseCallContext } from './parse-call-context.ts';

test.each([
  ['an empty context', {}, {}],
  ['a task', { taskID: 'task-1' }, { taskID: 'task-1' }],
  [
    'a job and its task',
    { taskID: 'task-1', jobID: 'job-1' },
    { taskID: 'task-1', jobID: 'job-1' },
  ],
])('it takes %s', (_name, value, expected) => {
  expect(parseCallContext(value)).toStrictEqual({ kind: 'valid', input: expected });
});

test('it freezes the context it takes', () => {
  const parsed = parseCallContext({ jobID: 'job-1' });

  expect(parsed.kind === 'valid' && Object.isFrozen(parsed.input)).toBeTrue();
});

test.each([
  ['a list', ['job-1']],
  ['null', null],
  ['a key core does not know', { jobID: 'job-1', rule: 'allow' }],
  ['an empty job ID', { jobID: '' }],
  ['a task ID that is no string', { taskID: 7 }],
])('it refuses %s', (_name, value) => {
  expect(parseCallContext(value)).toStrictEqual({ kind: 'invalid', issue: expect.any(String) });
});
