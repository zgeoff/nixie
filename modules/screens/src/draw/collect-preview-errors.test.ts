import { expect, test } from 'bun:test';
import { collectPreviewErrors } from './collect-preview-errors.ts';

test.each([
  {
    title: 'only what the screen reported for a region whose page is open there',
    known: [{ region: 'main', message: 'tide is not defined' }],
    drawn: [{ region: 'main', message: 'Uncaught ReferenceError: tide is not defined' }],
    openRegions: ['main'],
    expected: [{ region: 'main', message: 'tide is not defined' }],
  },
  {
    title: 'nothing for an open page that fails in the drawing alone',
    known: [],
    drawn: [{ region: 'main', message: 'tide is not defined' }],
    openRegions: ['main'],
    expected: [],
  },
  {
    title: 'what the drawing found for a region whose page is not open',
    known: [{ region: 'main', message: 'tide is not defined' }],
    drawn: [{ region: 'side', message: 'tide is not defined' }],
    openRegions: ['main'],
    expected: [
      { region: 'main', message: 'tide is not defined' },
      { region: 'side', message: 'tide is not defined' },
    ],
  },
  {
    title: 'one error for a page that reported it before it closed',
    known: [{ region: 'main', message: 'tide is not defined' }],
    drawn: [
      { region: 'main', message: 'tide is not defined' },
      { region: 'main', message: 'chart is not defined' },
    ],
    openRegions: [],
    expected: [
      { region: 'main', message: 'tide is not defined' },
      { region: 'main', message: 'chart is not defined' },
    ],
  },
  {
    title: 'each error of a widget that is on no screen',
    known: [{ region: null, message: 'gone.js is missing' }],
    drawn: [{ region: 'widget', message: 'tide is not defined' }],
    openRegions: [],
    expected: [
      { region: null, message: 'gone.js is missing' },
      { region: 'widget', message: 'tide is not defined' },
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
