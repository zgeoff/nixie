import { expect, test } from 'bun:test';
import { collectPreviewErrors } from './collect-preview-errors.ts';

test.each([
  {
    title: 'only what the screen reported for a region whose page is open there',
    known: [{ region: 'main', atMs: 1000, message: 'tide is not defined' }],
    drawn: [
      { region: 'main', atMs: 2000, message: 'Uncaught ReferenceError: tide is not defined' },
    ],
    openRegions: ['main'],
    expected: [{ region: 'main', atMs: 1000, message: 'tide is not defined' }],
  },
  {
    title: 'nothing for an open page that fails in the drawing alone',
    known: [],
    drawn: [{ region: 'main', atMs: 2000, message: 'tide is not defined' }],
    openRegions: ['main'],
    expected: [],
  },
  {
    title: 'what the drawing found for a region whose page is not open',
    known: [{ region: 'main', atMs: 1000, message: 'tide is not defined' }],
    drawn: [{ region: 'side', atMs: 2000, message: 'tide is not defined' }],
    openRegions: ['main'],
    expected: [
      { region: 'main', atMs: 1000, message: 'tide is not defined' },
      { region: 'side', atMs: 2000, message: 'tide is not defined' },
    ],
  },
  {
    title: 'one error, at the time of the drawing, for a closed page that still has it',
    known: [{ region: 'main', atMs: 1000, message: 'tide is not defined' }],
    drawn: [
      { region: 'main', atMs: 2000, message: 'tide is not defined' },
      { region: 'main', atMs: 2000, message: 'chart is not defined' },
    ],
    openRegions: [],
    expected: [
      { region: 'main', atMs: 2000, message: 'tide is not defined' },
      { region: 'main', atMs: 2000, message: 'chart is not defined' },
    ],
  },
  {
    title:
      'the earlier reports of a closed page at their own times, and the newest at that of the drawing',
    known: [
      { region: 'main', atMs: 500, message: 'tide is not defined' },
      { region: 'main', atMs: 1000, message: 'tide is not defined' },
      { region: 'main', atMs: 1500, message: 'moon is not defined' },
    ],
    drawn: [{ region: 'main', atMs: 2000, message: 'tide is not defined' }],
    openRegions: [],
    expected: [
      { region: 'main', atMs: 500, message: 'tide is not defined' },
      { region: 'main', atMs: 2000, message: 'tide is not defined' },
      { region: 'main', atMs: 1500, message: 'moon is not defined' },
    ],
  },
  {
    title: 'one error for a closed page whose long message the screen cut',
    known: [{ region: 'main', atMs: 1000, message: 'e'.repeat(1000) }],
    drawn: [{ region: 'main', atMs: 2000, message: 'e'.repeat(1200) }],
    openRegions: [],
    expected: [{ region: 'main', atMs: 2000, message: 'e'.repeat(1000) }],
  },
  {
    title: 'one error for a closed page whose code has another address in the drawing',
    known: [
      {
        region: 'main',
        atMs: 1000,
        message: 'Error: no tide\n    at /rpc/pages/screens/k4/draw.js:3',
      },
    ],
    drawn: [
      {
        region: 'main',
        atMs: 2000,
        message: 'Error: no tide\n    at /rpc/pages/screens/0/draw.js:3',
      },
    ],
    openRegions: [],
    expected: [
      {
        region: 'main',
        atMs: 2000,
        message: 'Error: no tide\n    at /rpc/pages/screens/k4/draw.js:3',
      },
    ],
  },
  {
    title: 'each error of a widget that is on no screen',
    known: [{ region: null, atMs: 1000, message: 'gone.js is missing' }],
    drawn: [{ region: 'widget', atMs: 2000, message: 'tide is not defined' }],
    openRegions: [],
    expected: [
      { region: null, atMs: 1000, message: 'gone.js is missing' },
      { region: 'widget', atMs: 2000, message: 'tide is not defined' },
    ],
  },
])('it lists $title', (given) => {
  const errors = collectPreviewErrors({
    known: given.known,
    drawn: given.drawn,
    openRegions: new Set(given.openRegions),
  });

  expect(errors).toStrictEqual([...given.expected]);
});
