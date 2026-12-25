import { expect, test } from 'bun:test';
import { runActionCommand } from './run-action-command.ts';

test.each([
  [{ kind: 'done', value: { day: '2030-11-04' } }, 0, '{"day":"2030-11-04"}'],
  [{ kind: 'done', value: null }, 0, '{"kind":"done"}'],
  [
    { kind: 'refused', reason: 'locked', detail: 'The shed is locked.' },
    1,
    'refused: The shed is locked.',
  ],
  [
    { kind: 'refused', reason: 'missing', detail: 'No shed \u001B[2J\u009B2J\nhere.' },
    1,
    String.raw`refused: No shed \u001b[2J\u009b2J\u000ahere.`,
  ],
  [{ kind: 'done', value: 'shed \u009B2J' }, 0, String.raw`"shed \u009b2J"`],
  [{ kind: 'unfinished', detail: 'Check the shed.' }, 1, 'unfinished: Check the shed.'],
] as const)('it prints the answer %j and exits with %i', async (answer, code, line) => {
  const lines: string[] = [];

  const exitCode = await runActionCommand({
    socketPath: '/shed/nixie.sock',
    requestAction: () => Promise.resolve({ kind: 'answered', answer }),
    print: (printed) => {
      lines.push(printed);
    },
  });

  expect({ exitCode, lines }).toStrictEqual({ exitCode: code, lines: [line] });
});
