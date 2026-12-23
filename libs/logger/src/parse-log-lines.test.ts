import { expect, test } from 'bun:test';
import { createLog } from './create-log.ts';
import { parseLogLines } from './parse-log-lines.ts';

test('it reads back each line of the log, and leaves out every other line', () => {
  const written: string[] = [];

  const log = createLog({
    write: (text) => {
      written.push(text);
    },
    clock: { now: () => 0 },
    level: 'info',
  });

  log('garden.watered', { beds: 3 });
  log('garden.pump_failed', { error: 'TypeError' }, 'warn');

  const lines = parseLogLines(
    `refused setting: no such bed\n${written.join('')}{"beds":2}\n{"time":"cut o`,
  );

  expect(lines).toStrictEqual([
    { event: 'garden.watered', beds: 3 },
    { event: 'garden.pump_failed', level: 'warn', error: 'TypeError' },
  ]);
});
