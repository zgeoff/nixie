import { expect, test } from 'bun:test';
import { pickWrittenBody } from './pick-written-body.ts';

test.each([
  {
    title: 'drops the quote of a fact under the new words of the user',
    text: 'Opens at ten',
    isByOwner: true,
    quote: undefined,
  },
  {
    title: 'keeps the quote under the new words of the assistant',
    text: 'Opens at ten',
    isByOwner: false,
    quote: 'nine, as ever',
  },
  {
    title: "keeps the quote under the user's change of a label alone",
    text: 'Opens at nine',
    isByOwner: true,
    quote: 'nine, as ever',
  },
])('it $title', (row) => {
  const current = {
    text: 'Opens at nine',
    gist: 'opening hours',
    topic: 'Library',
    triggers: [],
    subject: 'owner' as const,
    untilMs: null,
    sources: [],
    quote: 'nine, as ever',
  };

  const body = pickWrittenBody(
    current,
    { ...current, text: row.text, gist: 'hours' },
    row.isByOwner,
  );

  expect(body.quote).toBe(row.quote);
});
