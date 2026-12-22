import { expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

test('it names no particular sender or feature in its source', () => {
  const sources = readdirSync(import.meta.dir, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts'),
  );

  expect(sources).toContain('create-conversation.ts');

  // The time library names 2 of its fields schedule and scheduledFor, which name no sender.
  expect(sources.map((file) => readFileSync(join(import.meta.dir, file), 'utf8'))).toSatisfyAll(
    (text: string) =>
      !/reminder|(?!\bschedule: \{|\bscheduledFor\b)schedul|notebook|garden|task|\bv1\b/iu.test(
        text,
      ),
  );
});
