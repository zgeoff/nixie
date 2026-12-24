import { expect, test } from 'bun:test';
import { logPromptsWithoutSafety } from './log-prompts-without-safety.ts';

test('it writes one warning that names each prompt and what became of its safety part', () => {
  const lines: unknown[] = [];

  logPromptsWithoutSafety(
    (...line) => {
      lines.push(line);
    },
    [
      { prompt: 'session', safety: 'replaced' },
      { prompt: 'compaction', safety: 'left-out' },
    ],
  );

  expect(lines).toStrictEqual([
    ['prompts.safety_missing', { prompts: 'session replaced, compaction left-out' }, 'warn'],
  ]);
});

test('it writes nothing when every prompt has its safety part', () => {
  const lines: unknown[] = [];

  logPromptsWithoutSafety((...line) => {
    lines.push(line);
  }, []);

  expect(lines).toStrictEqual([]);
});
