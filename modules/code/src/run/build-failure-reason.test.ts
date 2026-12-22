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
    title: 'cuts a program and a line of 3 characters or fewer, each quoted whole',
    error: new Error('lost "pwd" after "42"'),
    held: ['pwd', '42\n'],
    reason: 'lost "[cut]" after "[cut]"',
  },
  {
    title: 'keeps the words that only hold a line of 3 characters or fewer',
    error: new Error('it hit the limit of x64'),
    held: ['mit\n64\n}'],
    reason: 'it hit the limit of x64',
  },
  {
    title: 'removes a whole secret before it cuts a program that holds part of it',
    error: new Error('failed with garden-prefix-private-suffix'),
    held: ['echo garden-prefix'],
    reason: 'failed with [secret removed]',
  },
  {
    title: 'cuts a program that holds a whole secret',
    error: new Error('exec of cat garden-prefix-private-suffix failed'),
    held: ['cat garden-prefix-private-suffix'],
    reason: 'exec of [cut] failed',
  },
  {
    // The time limit fails a cut whose time grows with the square of the length.
    title: 'cuts a program of 100,000 characters, quoted whole',
    error: new Error('dig '.repeat(25_000)),
    held: ['dig '.repeat(25_000)],
    reason: '[cut]',
  },
  {
    title: 'describes a thrown value that is no error',
    error: 'the socket closed',
    held: [],
    reason: 'the socket closed',
  },
])('it $title', (row) => {
  const reason = buildFailureReason(row.error, row.held, (text) =>
    text.replaceAll('garden-prefix-private-suffix', '[secret removed]'),
  );

  expect(reason).toBe(row.reason);
});
