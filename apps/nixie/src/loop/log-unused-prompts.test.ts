import { expect, test } from 'bun:test';
import { logUnusedPrompts } from './log-unused-prompts.ts';

test('it writes one warning that names each prompt that is not used', () => {
  const lines: unknown[] = [];

  logUnusedPrompts(
    (...line) => {
      lines.push(line);
    },
    ['session', 'compaction'],
  );

  expect(lines).toStrictEqual([['prompts.unused', { prompts: 'session, compaction' }, 'warn']]);
});

test('it writes nothing when every prompt is used', () => {
  const lines: unknown[] = [];

  logUnusedPrompts((...line) => {
    lines.push(line);
  }, []);

  expect(lines).toStrictEqual([]);
});
