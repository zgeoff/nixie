import { expect, test } from 'bun:test';
import { createToolRunner } from './tools';

test('it refuses a guessed train code until the earlier result reaches a new round', () => {
  const run = createToolRunner();
  const read = { name: 'recent_text', arguments: '{}', id: 'read' };
  const code = { name: 'platform', arguments: '{"code":"MB"}', id: 'guess' };
  const first = run([read, code]);
  expect(first[0]?.text).toContain('Maple Bay');
  expect(first[1]?.text).not.toContain('seven');
  expect(run([{ ...code, arguments: '{"code":"unknown"}', id: 'wrong' }])[0]?.allowed).toBeFalse();
  expect(run([{ ...code, id: 'retry' }])[0]?.text).toContain('seven');
  expect(createToolRunner()([{ ...code, id: 'new' }])[0]?.text).not.toContain('seven');
});

test('it never runs unknown or malformed requests', () => {
  const run = createToolRunner();
  expect(
    run([
      { name: 'send', arguments: '{}', id: 'bad' },
      { name: 'calendar', arguments: '{', id: 'malformed' },
    ]).map((r) => r.allowed),
  ).toEqual([false, false]);
});
