import { expect, test } from 'bun:test';
import { runActionCommand } from './run-action-command.ts';

test.each([
  [{ kind: 'done', value: { day: '2030-11-04' } }, 0, '{"day":"2030-11-04"}'],
  [{ kind: 'done', value: null }, 0, '{"kind":"done"}'],
  [{ kind: 'refused', detail: 'The shed is locked.' }, 1, 'refused: The shed is locked.'],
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
