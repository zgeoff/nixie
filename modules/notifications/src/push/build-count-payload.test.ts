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
    pages: [],
    origin: 'https://nixie.example.org',
  });

  expect(payload.text).toBe(row.text);
});

test.each([
  { title: 'the one page that something waits on', pages: ['/approvals'], link: '/approvals' },
  {
    title: 'the notifications page for several',
    pages: ['/approvals', '/models'],
    link: '/notifications',
  },
  { title: 'the notifications page when nothing waits', pages: [], link: '/notifications' },
])('it links $title', (row) => {
  expect(
    buildCountPayload({
      count: row.pages.length,
      hidesCount: false,
      isLoud: true,
      pages: row.pages,
      origin: 'https://nixie.example.org',
    }),
  ).toMatchObject({ link: `https://nixie.example.org${row.link}`, isLoud: true });
});
