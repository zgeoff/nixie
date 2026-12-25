import { expect, test } from 'bun:test';
import { buildCountPayload } from './build-count-payload.ts';

test.each([
  { count: 0, hidesCount: false, text: 'Nothing waits for you now.' },
  { count: 1, hidesCount: false, text: 'nixie has 1 thing for you.' },
  { count: 3, hidesCount: false, text: 'nixie has 3 things for you.' },
  { count: 0, hidesCount: true, text: 'Nothing waits for you now.' },
  { count: 1, hidesCount: true, text: 'Open nixie for an update.' },
  { count: 3, hidesCount: true, text: 'Open nixie for an update.' },
])('it says "$text" for $count with the count hidden: $hidesCount', (row) => {
  const payload = buildCountPayload({
    count: row.count,
    hidesCount: row.hidesCount,
    isLoud: false,
    origin: 'https://nixie.example.org',
  });

  expect(payload.text).toBe(row.text);
});

test('it links the approvals, also when nothing waits', () => {
  const links = [0, 2].map(
    (count) =>
      buildCountPayload({
        count,
        hidesCount: false,
        isLoud: true,
        origin: 'https://nixie.example.org',
      }).link,
  );

  expect(links).toStrictEqual([
    'https://nixie.example.org/approvals',
    'https://nixie.example.org/approvals',
  ]);
});
