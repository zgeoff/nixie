import { expect, test } from 'bun:test';
import { applyEdits } from './apply-edits.ts';

test('it puts each edit in its place, in an object or a list, and keeps the rest', () => {
  const input = {
    prompt: 'persona',
    append: 'Bye.',
    changes: [
      { find: 'rain', replace: 'mist' },
      { find: 'sun', replace: 'shade' },
    ],
  };

  const edited = applyEdits(input, [
    { path: ['append'], value: 'Good night.' },
    { path: ['changes', 1, 'replace'], value: 'dusk' },
  ]);

  expect(edited).toStrictEqual({
    prompt: 'persona',
    append: 'Good night.',
    changes: [
      { find: 'rain', replace: 'mist' },
      { find: 'sun', replace: 'dusk' },
    ],
  });
});

test('it leaves an input alone that has no such place', () => {
  expect(applyEdits({ body: 'Sow.' }, [{ path: ['body', 'text'], value: 'Rake.' }])).toStrictEqual({
    body: 'Sow.',
  });
});
