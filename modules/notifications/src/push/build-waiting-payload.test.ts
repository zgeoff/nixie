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
    items: row.texts.map((text) => ({ text })),
    isLoud: false,
    origin: 'https://nixie.example.org',
  });

  expect(payload.text).toBe(row.text);
});

test.each([
  { title: 'the approvals when nothing waits', pages: [], path: '/approvals' },
  { title: 'the approvals for what names no page', pages: [undefined], path: '/approvals' },
  { title: 'the page that the one thing names', pages: ['/google'], path: '/google' },
  { title: 'the page that every thing names', pages: ['/google', '/google'], path: '/google' },
  {
    title: 'the approvals when the pages differ',
    pages: ['/google', '/servers'],
    path: '/approvals',
  },
  {
    title: 'the approvals when one thing names none',
    pages: ['/google', undefined],
    path: '/approvals',
  },
])('it opens $title', (row) => {
  const items = row.pages.map((page) => ({
    text: 'A waiting thing',
    ...(page === undefined ? {} : { page }),
  }));

  const payload = buildWaitingPayload({
    items,
    isLoud: true,
    origin: 'https://nixie.example.org',
  });

  expect(payload.link).toBe(`https://nixie.example.org${row.path}`);
});
