import { expect, test } from 'bun:test';
import { pickRepeatKey } from './pick-repeat-key.ts';

test('it keeps a stored key made before weekdays were sorted', () => {
  const stored =
    'wait/["weekly",1,[["wed",null],["tue",null]],null,null,["09:00"],"",null,"UTC","once"]';

  const key = pickRepeatKey(
    'wait',
    {
      repeat: {
        frequency: 'weekly',
        byDay: [{ day: 'wed' }, 'tue'],
        at: ['09:00'],
        starts: '2027-06-01',
      },
      zone: 'UTC',
      catchUp: 'once',
    },
    (text) => text,
    stored,
  );

  expect(key).toBe(stored);
});
