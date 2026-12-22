import { expect, test } from 'bun:test';
import { buildFailureReason } from './build-failure-reason.ts';

test.each([
  {
    title: 'leaves an error alone that quotes nothing of the run',
    error: new Error('the guest went away'),
    held: ['echo 42 herons', '42 herons\n'],
    reason: 'the guest went away',
  },
  {
    title: 'cuts each line it quotes, and keeps the words between them',
    error: new Error('exec of echo 42 herons; seq 3 failed after "42 herons counted"'),
    held: ['echo 42 herons; seq 3', '42 herons counted\n'],
    reason: 'exec of [cut] failed after "[cut]"',
  },
  {
    title: 'cuts part of a long line',
    error: new Error('near "herons.filter((heron) => heron"'),
    held: ['const grey = herons.filter((heron) => heron.isGrey);'],
    reason: 'near "[cut]"',
  },
  {
    title: 'cuts a short line quoted whole',
    error: new Error('it said beet'),
    held: ['beet\nchard\n'],
    reason: 'it said [cut]',
  },
  {
    title: 'describes a thrown value that is no error',
    error: 'the socket closed',
    held: [],
    reason: 'the socket closed',
  },
])('it $title', (row) => {
  expect(buildFailureReason(row.error, row.held)).toBe(row.reason);
});

test('it keeps the first 500 characters of a long error', () => {
  const reason = buildFailureReason(new Error('a'.repeat(600)), []);

  expect(reason).toHaveLength(500);
});
