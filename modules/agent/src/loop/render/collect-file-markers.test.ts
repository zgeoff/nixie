import { expect, test } from 'bun:test';
import type { KeptFile } from '../state/types.ts';
import { collectFileMarkers } from './collect-file-markers.ts';
import type { FileFact } from './types.ts';

function setupTest() {
  return {
    fact: (shortID: string, name: string): FileFact => ({ shortID, name, gone: null }),
    picture: (fileID: string): KeptFile => ({ fileID, mediaType: 'image/png', bytes: 30 }),
  };
}

test('it numbers the files that came with a message by kind, in the order sent', () => {
  const ctx = setupTest();

  const markers = collectFileMarkers({
    eventID: 'e-1',
    blockID: 'b7f2',
    kept: {
      files: [
        ctx.picture('f-1'),
        { fileID: 'f-2', mediaType: 'audio/mp4', bytes: 90, durationMs: 41_000 },
        ctx.picture('f-3'),
        { fileID: 'f-4', mediaType: 'application/pdf', bytes: 48_211 },
      ],
    },
    request: {
      facts: new Map([
        ['f-1', ctx.fact('fle_8k2m', 'fern.png')],
        ['f-2', ctx.fact('fle_3q7d', 'voice note.m4a')],
        ['f-3', ctx.fact('fle_5h6j', 'moss.png')],
        ['f-4', ctx.fact('fle_9t4w', 'plan "b".pdf')],
      ]),
      pictures: new Map(),
      seesPictures: true,
    },
  });

  expect(markers).toStrictEqual([
    { place: 'e-1/files/0', line: '<dropped-image id="b7f2-1" n="1" file="fle_8k2m"/>' },
    {
      place: 'e-1/files/1',
      line: '<dropped-audio id="b7f2-2" n="1" file="fle_3q7d" name="voice note.m4a" duration="0:41"/>',
    },
    { place: 'e-1/files/2', line: '<dropped-image id="b7f2-3" n="2" file="fle_5h6j"/>' },
    {
      place: 'e-1/files/3',
      line: '<dropped-file id="b7f2-4" n="1" file="fle_9t4w" name="plan &quot;b&quot;.pdf" type="application/pdf" bytes="48211"/>',
    },
  ]);
});

test('it marks a picture that a feature showed apart from what the user sent', () => {
  const ctx = setupTest();

  const markers = collectFileMarkers({
    eventID: 'e-1',
    blockID: 'c08d',
    kept: { pictures: [ctx.picture('f-1')] },
    request: {
      facts: new Map([['f-1', ctx.fact('fle_2m5n', 'fern.png')]]),
      pictures: new Map(),
      seesPictures: true,
    },
  });

  expect(markers).toStrictEqual([
    { place: 'e-1/pictures/0', line: '<tool-image id="c08d-t1" file="fle_2m5n"/>' },
  ]);
});

test.each([
  { unshown: 'missing', reason: 'gone' },
  { unshown: 'damaged', reason: 'damaged' },
  { unshown: 'unreadable', reason: 'unreadable' },
  { unshown: 'too-big', reason: 'too big' },
] as const)('it says why no request shows a picture that is $unshown', (row) => {
  const markers = collectFileMarkers({
    eventID: 'e-1',
    blockID: 'b7f2',
    kept: { files: [{ fileID: 'f-1', mediaType: 'image/png', unshown: row.unshown }] },
  });

  expect(markers).toStrictEqual([
    {
      place: 'e-1/files/0',
      line: `<dropped-image id="b7f2-1" n="1" shown="no" reason="${row.reason}"/>`,
    },
  ]);
});

test('it says that a file was forgotten since its message came', () => {
  const ctx = setupTest();

  const markers = collectFileMarkers({
    eventID: 'e-1',
    blockID: 'b7f2',
    kept: { files: [ctx.picture('f-1')] },
    request: {
      facts: new Map([['f-1', { shortID: null, name: null, gone: 'missing' as const }]]),
      pictures: new Map(),
      seesPictures: true,
    },
  });

  expect(markers).toStrictEqual([
    {
      place: 'e-1/files/0',
      line: '<dropped-image id="b7f2-1" n="1" shown="no" reason="gone"/>',
    },
  ]);
});

test('it says that a model sees no pictures', () => {
  const ctx = setupTest();

  const markers = collectFileMarkers({
    eventID: 'e-1',
    blockID: 'b7f2',
    kept: { files: [ctx.picture('f-1')] },
    request: {
      facts: new Map([['f-1', ctx.fact('fle_8k2m', 'fern.png')]]),
      pictures: new Map(),
      seesPictures: false,
    },
  });

  expect(markers).toStrictEqual([
    {
      place: 'e-1/files/0',
      line: '<dropped-image id="b7f2-1" n="1" file="fle_8k2m" shown="no" reason="this model sees no pictures"/>',
    },
  ]);
});
