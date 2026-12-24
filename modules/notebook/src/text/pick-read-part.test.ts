import { expect, test } from 'bun:test';
import { pickReadPart } from './pick-read-part.ts';

function setupTest() {
  const text = 'First part.\n\nSecond (part).\n\nThird part.';

  return { text };
}

test.each([
  [{}, 'First part.\n\n', 1],
  [{ part: 2 }, 'Second (part).\n\n', 2],
  [{ part: 3 }, 'Third part.', 3],
] as const)('it cuts at a paragraph and gives the part asked for with %p', (query, body, part) => {
  const ctx = setupTest();

  expect(pickReadPart(ctx.text, { ...query, partBytes: 20 })).toStrictEqual({
    kind: 'shown',
    body,
    part,
    parts: 3,
    matches: null,
  });
});

test('it gives the whole text as one part', () => {
  const ctx = setupTest();

  expect(pickReadPart(ctx.text, { part: 'all', partBytes: 5 })).toStrictEqual({
    kind: 'shown',
    body: ctx.text,
    part: 1,
    parts: 1,
    matches: null,
  });
});

test('it gives the part of the first match of plain text in any case, with every match', () => {
  const ctx = setupTest();

  expect(pickReadPart(ctx.text, { find: '(PART)', partBytes: 20 })).toStrictEqual({
    kind: 'shown',
    body: 'Second (part).\n\n',
    part: 2,
    parts: 3,
    matches: [{ part: 2, text: ctx.text }],
  });
});

test('it gives the first 10 matches', () => {
  const shown = pickReadPart('bean '.repeat(30), { find: 'bean', partBytes: 1000 });
  const matched = shown.kind === 'shown' ? shown.matches?.map((match) => match.part) : null;

  expect(matched).toStrictEqual(Array.from({ length: 10 }, () => 1));
});

test.each([
  [{ part: 4 }, { kind: 'no-part', parts: 3 }],
  [{ find: 'nowhere' }, { kind: 'no-match', parts: 3 }],
] as const)('it refuses %p with the number of parts', (query, refusal) => {
  const ctx = setupTest();

  expect(pickReadPart(ctx.text, { ...query, partBytes: 20 })).toStrictEqual({
    kind: 'refused',
    refusal,
  });
});
