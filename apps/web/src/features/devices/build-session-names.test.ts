import { expect, test } from 'bun:test';
import { buildSessionNames } from './build-session-names.ts';

test('it tells browsers with one name apart by the start of their session ID, and names one without a name by that', () => {
  const names = buildSessionNames([
    { sessionID: 's3bd17g0-8q', deviceName: 'Upper shelf' },
    { sessionID: 'c2xksw59-q1', deviceName: '  Upper   shelf\t' },
    { sessionID: 'z2mw10tk-46', deviceName: 'Desk' },
    { sessionID: 'k9ht42pp-07', deviceName: null },
    { sessionID: 'w1rr80nd-3x', deviceName: ' \t ' },
  ]);

  expect([...names]).toStrictEqual([
    ['s3bd17g0-8q', 'Upper shelf (s3bd17g0)'],
    ['c2xksw59-q1', 'Upper shelf (c2xksw59)'],
    ['z2mw10tk-46', 'Desk'],
    ['k9ht42pp-07', 'k9ht42pp'],
    ['w1rr80nd-3x', 'w1rr80nd'],
  ]);
});
