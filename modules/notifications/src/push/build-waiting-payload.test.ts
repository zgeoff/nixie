import { expect, test } from 'bun:test';
import { buildWaitingPayload } from './build-waiting-payload.ts';

test.each([
  { texts: [], text: 'Nothing waits for you now.' },
  { texts: ['Send the seed order'], text: 'Send the seed order' },
  {
    texts: ['Send the seed order', "Your sign-up at seeds.example isn't finished."],
    text: "Send the seed order\nYour sign-up at seeds.example isn't finished.",
  },
])('it says "$text" for what waits', (row) => {
  const payload = buildWaitingPayload({
    texts: row.texts,
    isLoud: false,
    origin: 'https://nixie.example.org',
  });

  expect(payload.text).toBe(row.text);
});

test('it links the approvals, also when nothing waits', () => {
  const links = [[], ['Send the seed order']].map(
    (texts) =>
      buildWaitingPayload({ texts, isLoud: true, origin: 'https://nixie.example.org' }).link,
  );

  expect(links).toStrictEqual([
    'https://nixie.example.org/approvals',
    'https://nixie.example.org/approvals',
  ]);
});
